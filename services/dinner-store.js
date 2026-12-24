const { callCloud, getErrorMessage } = require('../utils/cloud')
const { chinaDateKey } = require('../utils/family-activity')
const planner = require('../utils/dinner-planner')
const { authStore } = require('./auth-store')
const { householdStore } = require('./household-store')
const { preferenceStore } = require('./preference-store')
const { store } = require('./kitchen-store')

const STORAGE_KEY = 'cailanzi_dinner_v1'
const SAVE_DELAY_MS = 400
// Matches the cloud function: long enough to learn a household's taste.
const RECENT_DAYS = 60
const MAX_DISHES = 12
const MAX_CANDIDATES = 24

function emptyState(overrides = {}) {
  return {
    householdId: '',
    date: chinaDateKey(),
    servings: 2,
    // `planned` stops an intentionally emptied menu from being refilled behind the user's back.
    planned: false,
    // Only an automatic menu nobody has edited may be replanned when new history arrives.
    touched: false,
    dishes: [],
    seen: [],
    candidates: [],
    status: 'open',
    shared: false,
    shareToken: '',
    votes: { voterCount: 0, byDish: {} },
    recent: [],
    // Dishes swapped away tonight; the planner learns from them.
    rejected: [],
    // Menus prepared for the next evenings, so a reminder and the page it opens show the same dishes.
    upcoming: [],
    // Generated shopping rows already bought today, so later menu edits do not ask for them again.
    bought: [],
    // `synced` means a cloud table exists; `dirty` means it is missing the latest local edit.
    synced: false,
    dirty: false,
    ...overrides,
  }
}

function preparedFor(upcoming, date) {
  const prepared = upcoming.find((item) => item.date === date)
  return prepared ? prepared.dishes : []
}

function unique(ids) { return Array.from(new Set(ids)) }

// Owns tonight's menu. It works fully offline; the cloud copy only exists once a menu is shared or decided.
class DinnerStore {
  constructor() {
    this.state = emptyState()
    this.syncError = ''
    this.listeners = []
    this.initialized = false
    this.revision = 0
    this.saving = null
    this.refreshing = null
    this.saveTimer = null
    this.exclusionsKey = ''
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter((item) => item !== listener) }
  }

  emit() { this.listeners.slice().forEach((listener) => listener()) }

  init() {
    if (!this.initialized) {
      this.initialized = true
      const saved = wx.getStorageSync(STORAGE_KEY)
      if (saved && typeof saved === 'object' && Array.isArray(saved.dishes)) this.state = emptyState(saved)
      store.subscribe(() => this.handleSourceChange())
      preferenceStore.subscribe(() => this.handlePreferenceChange())
    }
    store.init()
    preferenceStore.init()
    this.exclusionsKey = preferenceStore.exclusions().join()
    this.rollover()
    this.handleSourceChange()
    return this.refresh()
  }

  persist() {
    wx.setStorageSync(STORAGE_KEY, this.state)
    this.emit()
  }

  // Starts a clean menu every day; yesterday's dishes are remembered so they are not suggested again.
  rollover() {
    if (this.state.date === chinaDateKey()) return
    const { recent, servings, householdId, upcoming } = this.state
    this.state = emptyState({ householdId, servings, upcoming, recent: recent.concat(this.todayRecord() || []).slice(-RECENT_DAYS) })
    this.persist()
  }

  // What tonight will look like in the history; shown dishes count as recent, only decided ones as liked.
  todayRecord() {
    const { date, dishes, rejected, status } = this.state
    return dishes.length ? { date, dishes, rejected, decided: status === 'decided' } : null
  }

  preparedDishes() { return preparedFor(this.state.upcoming, this.state.date) }

  isUsable(id) {
    const recipe = store.findRecipe(id)
    const meta = recipe && preferenceStore.recipeMeta(recipe)
    return Boolean(recipe && !meta.excluded && !meta.hidden)
  }

  isExcluded(id) {
    const recipe = store.findRecipe(id)
    return Boolean(recipe && preferenceStore.recipeMeta(recipe).excluded)
  }

  // A newly avoided ingredient also has to reach menus the cloud already holds, after loading their latest version.
  handlePreferenceChange() {
    this.handleSourceChange()
    const key = preferenceStore.exclusions().join()
    if (key === this.exclusionsKey) return
    this.exclusionsKey = key
    this.refresh()
  }

  // Keeps avoided dishes out of the menus the cloud holds: tonight's open one and the evenings a reminder will
  // announce. Runs right after a refresh, so an outdated phone cannot overwrite what someone else at home changed.
  // A shared or decided menu is left alone: people have voted or shopped, so the page only flags the dish.
  applyExclusions() {
    if (!store.recipes.length) return
    const isAllowed = (id) => !this.isExcluded(id)
    const { status, shared, synced, upcoming, date } = this.state
    if (status === 'decided') store.dropDinnerShopping(this.omittedShoppingIds())
    if (status === 'open' && !shared && !this.state.dishes.every(isAllowed)) this.update({ dishes: this.withReplacements(isAllowed) })
    const prepared = this.preparedDishes()
    const announcesOther = !synced && prepared.length > 0 && prepared.join() !== this.state.dishes.join()
    const later = upcoming.some((item) => item.date > date && !item.dishes.every(isAllowed))
    if (later) this.state.upcoming = this.planUpcoming((day) => preparedFor(upcoming, day).filter(isAllowed))
    if (!announcesOther && !later) return
    this.state.dirty = true
    this.revision += 1
    this.persist()
    this.queueSave()
  }

  planUpcoming(keepFor) {
    return planner.planUpcoming({ ...this.plannerOptions(), recent: this.state.recent.concat(this.todayRecord() || []), keepFor })
  }

  // Reacts to recipes, preferences or the household changing underneath the current menu.
  handleSourceChange() {
    this.rememberSettledPurchase()
    if (store.householdId && this.state.householdId && store.householdId !== this.state.householdId) {
      this.state = emptyState({ householdId: store.householdId })
      this.persist()
      this.refresh()
    }
    if (!store.recipes.length) return
    if (!this.state.planned) {
      const servings = store.state.servings
      const dishes = planner.planMenu({ ...this.plannerOptions(), servings, keep: this.preparedDishes().filter((id) => this.isUsable(id)) })
      this.state = { ...this.state, planned: true, servings, dishes, seen: unique(this.state.seen.concat(dishes)) }
      this.persist()
      return
    }
    // A menu that other people can already see only changes when someone edits it.
    if (!this.state.synced && !this.state.dirty) this.replaceUnusable()
  }

  // Swaps out dishes that were deleted, hidden or excluded since the menu was planned. This is not a personal edit,
  // so a newer menu from the cloud may still take its place.
  replaceUnusable() {
    const isAllowed = (id) => this.isUsable(id)
    if (this.state.dishes.every(isAllowed)) return
    const dishes = this.withReplacements(isAllowed)
    this.state = { ...this.state, dishes, seen: unique(this.state.seen.concat(dishes)) }
    this.persist()
  }

  withReplacements(isAllowed) {
    return this.state.dishes.filter((id) => !isAllowed(id)).reduce((menu, id) => {
      const result = planner.swapDish({ ...this.plannerOptions(), dishes: menu, seen: this.state.seen, id })
      return result ? menu.map((dishId) => (dishId === id ? result.id : dishId)) : menu.filter((dishId) => dishId !== id)
    }, this.state.dishes)
  }

  plannerOptions() {
    return {
      recipes: store.recipes,
      servings: this.state.servings,
      today: this.state.date,
      recent: this.state.recent,
      maxTime: preferenceStore.data.preferredMaxTime,
      metaOf: (recipe) => preferenceStore.recipeMeta(recipe),
    }
  }

  // Applies a local edit; menus that relatives or housemates can already see are pushed to the cloud.
  update(changes) {
    this.state = { ...this.state, ...changes, touched: true }
    if (changes.dishes) {
      this.state.seen = unique(this.state.seen.concat(changes.dishes))
      // A dish that came back to the menu was not really rejected.
      this.state.rejected = this.state.rejected.filter((id) => !changes.dishes.includes(id))
      if (this.state.shared) this.state.candidates = unique(changes.dishes.concat(this.state.candidates)).slice(0, MAX_CANDIDATES)
    }
    const decided = this.state.status === 'decided'
    if (decided) this.state.upcoming = this.planUpcoming()
    this.revision += 1
    // A prepared menu is what today's reminder will announce, so edits to it have to reach the cloud as well.
    if (this.state.shared || decided || this.state.synced || this.preparedDishes().length) {
      this.state.dirty = true
      this.queueSave()
    }
    this.persist()
    if (decided) this.writeShopping()
  }

  recipesOf(ids) { return ids.map((id) => store.findRecipe(id)).filter(Boolean) }

  // Everything tonight's dishes need, minus garnishes that will be left out.
  shoppingItems() {
    const recipes = this.recipesOf(this.state.dishes).map((recipe) => {
      const { omittedIds } = preferenceStore.recipeMeta(recipe)
      return { ...recipe, ingredients: (recipe.ingredients || []).filter((item) => !omittedIds.includes(item[0])) }
    })
    return planner.shoppingItemsFor(recipes, this.state.servings)
  }

  // Rows that are on tonight's full list only because of garnishes someone avoids.
  omittedShoppingIds() {
    const needed = new Set(this.shoppingItems().map((item) => item.id))
    return planner.shoppingItemsFor(this.recipesOf(this.state.dishes), this.state.servings).map((item) => item.id).filter((id) => !needed.has(id))
  }

  // Rows of a purchase that is still unconfirmed stay as they were sent; changing them would put bought food back on the
  // list once the cloud turns out to have finished it.
  writeShopping() {
    const bought = new Set(this.state.bought)
    const purchase = store.unsettledPurchase()
    const sent = (item) => purchase && purchase.ids.includes(item.id) && store.findShopping(item.id)
    return store.setDinnerShopping(this.shoppingItems().filter((item) => !bought.has(item.id)).map((item) => {
      const row = sent(item)
      return row ? { ...item, quantity: row.purchaseQuantity, sources: row.sources } : item
    }))
  }

  // A purchase whose answer got lost still counts as bought once its rows are gone from the list.
  rememberSettledPurchase() {
    const bought = unique(this.state.bought.concat(store.settlePurchase()))
    if (bought.length === this.state.bought.length) return
    this.state = { ...this.state, bought }
    this.persist()
  }

  // Rebuilds the whole list on request, including things bought earlier today.
  rebuildShopping() {
    if (!this.recipesOf(this.state.dishes).length) throw new Error('今晚还没有选菜')
    this.state = { ...this.state, bought: [] }
    this.persist()
    return this.writeShopping()
  }

  // Runs the given way of finishing a purchase, then remembers the rows so later menu edits do not ask for them again.
  async finishShopping(boughtIds, finish) {
    const result = await finish()
    this.state = { ...this.state, bought: unique(this.state.bought.concat(boughtIds)) }
    this.persist()
    return result
  }

  swap(id) {
    const result = planner.swapDish({ ...this.plannerOptions(), dishes: this.state.dishes, seen: this.state.seen, id })
    if (!result) return false
    if (result.exhausted) {
      const slot = planner.classifyRecipe(store.findRecipe(id))
      this.state.seen = this.state.seen.filter((seenId) => {
        const recipe = store.findRecipe(seenId)
        return recipe && planner.classifyRecipe(recipe) !== slot
      })
    }
    this.update({
      dishes: this.state.dishes.map((dishId) => (dishId === id ? result.id : dishId)),
      rejected: unique(this.state.rejected.concat(id)).slice(-MAX_CANDIDATES),
    })
    return true
  }

  replan() {
    this.update({ dishes: planner.planMenu({ ...this.plannerOptions(), avoid: unique(this.state.seen.concat(this.state.dishes)) }) })
  }

  toggleDish(id) {
    const selected = this.state.dishes.includes(id)
    if (!selected && this.state.dishes.length >= MAX_DISHES) throw new Error(`今晚最多选 ${MAX_DISHES} 道菜`)
    const dishes = selected ? this.state.dishes.filter((dishId) => dishId !== id) : this.state.dishes.concat(id)
    this.update({ planned: true, dishes, status: dishes.length ? this.state.status : 'open' })
    return !selected
  }

  // A complete meal joining a full table needs a decision: eat only that, or cook it for one person.
  needsMealChoice(id) {
    const recipe = store.findRecipe(id)
    return Boolean(recipe && !this.state.dishes.includes(id) && planner.classifyRecipe(recipe) === 'meal' && planner.isSharedTable(this.recipesOf(this.state.dishes)))
  }

  serveOnly(id) { this.update({ planned: true, dishes: [id] }) }

  // Resizes an untouched menu to the new head count; a customised menu only changes its amounts.
  adjustServings(delta) {
    const servings = Math.min(8, Math.max(1, this.state.servings + Number(delta)))
    if (servings === this.state.servings) return
    const shape = (slots) => slots.slice().sort().join()
    const slots = this.recipesOf(this.state.dishes).map(planner.classifyRecipe)
    const untouched = shape(slots) === shape(planner.slotsFor(this.state.servings))
    const dishes = untouched && this.state.status === 'open'
      ? planner.planMenu({ ...this.plannerOptions(), servings, keep: this.state.dishes })
      : this.state.dishes
    this.update({ servings, dishes })
    store.setServings(servings)
  }

  // Merges votes from the shared table with today's "想吃" marks; someone who did both is counted once by name.
  wantedBy() {
    const { byDish } = this.state.votes
    const result = Object.keys(byDish).reduce((names, id) => ({ ...names, [id]: byDish[id].slice() }), {})
    householdStore.todayWishes().forEach((wish) => {
      const voted = result[wish.recipeId] || []
      const names = (wish.members || []).map((member) => (member.isSelf ? '我' : member.nickname))
      result[wish.recipeId] = voted.concat(names.filter((name) => !voted.includes(name)))
    })
    return result
  }

  // Swaps a requested dish into the menu, replacing the least wanted dish of the same kind.
  takeWanted(id) {
    const recipe = store.findRecipe(id)
    if (!recipe || this.state.dishes.includes(id)) return
    const slot = planner.classifyRecipe(recipe)
    const wantedBy = this.wantedBy()
    const count = (dishId) => (wantedBy[dishId] || []).length
    const replaced = this.recipesOf(this.state.dishes)
      .filter((dish) => planner.classifyRecipe(dish) === slot)
      .map((dish) => dish.id)
      .reduce((least, dishId) => (least === null || count(dishId) < count(least) ? dishId : least), null)
    this.update({ dishes: replaced ? this.state.dishes.map((dishId) => (dishId === replaced ? id : dishId)) : this.state.dishes.concat(id) })
  }

  votedMenu() {
    const wantedBy = this.wantedBy()
    const counts = Object.keys(wantedBy).reduce((result, id) => ({ ...result, [id]: wantedBy[id].length }), {})
    return planner.menuFromVotes({ dishes: this.state.dishes, candidates: unique(this.state.candidates.concat(Object.keys(counts))).filter((id) => !this.isExcluded(id)), counts, recipes: store.recipes })
  }

  followVotes() { this.update({ dishes: this.votedMenu() }) }

  decide() {
    if (!this.recipesOf(this.state.dishes).length) throw new Error('先选一道菜吧')
    this.update({ status: 'decided' })
  }

  reopen() { this.update({ status: 'open' }) }

  // Must stay synchronous because WeChat reads the share card immediately; saving continues in the background.
  prepareShare() {
    const recipes = this.recipesOf(this.state.dishes)
    if (!this.state.shareToken || !recipes.length) return null
    if (!this.state.shared) {
      this.state = { ...this.state, shared: true, candidates: planner.buildCandidates({ ...this.plannerOptions(), dishes: this.state.dishes }) }
    }
    this.state.dirty = true
    this.revision += 1
    this.persist()
    this.save()
    return { token: this.state.shareToken, recipes, decided: this.state.status === 'decided' }
  }

  queueSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.save() }, SAVE_DELAY_MS)
  }

  // Skips the debounce when the page is about to leave the screen.
  flush() {
    if (!this.saveTimer) return
    clearTimeout(this.saveTimer)
    this.saveTimer = null
    this.save()
  }

  // Serialises saves and repeats until the newest local edit has reached the cloud.
  save() {
    if (!this.saving) this.saving = this.runSave().finally(() => { this.saving = null })
    return this.saving
  }

  async runSave() {
    while (this.state.dirty && this.state.dishes.length && this.state.date === chinaDateKey()) {
      const revision = this.revision
      const { date, servings, dishes, candidates, status, shared, shareToken, householdId, rejected, upcoming } = this.state
      try {
        const table = await callCloud('dinner', 'saveTonight', {
          payload: { date, servings, dishes, candidates, status, shared: shared && Boolean(shareToken), shareToken, householdId, rejected, upcoming },
        })
        this.syncError = ''
        if (revision === this.revision) this.adoptTable(table)
      } catch (error) {
        this.syncError = getErrorMessage(error)
        console.warn('dinner save failed', error)
        this.emit()
        return
      }
    }
  }

  adoptTable(table) {
    this.state = {
      ...this.state,
      planned: true,
      synced: true,
      dirty: false,
      servings: table.servings,
      dishes: table.dishes,
      seen: unique(this.state.seen.concat(table.dishes)),
      candidates: table.candidates,
      rejected: table.rejected || this.state.rejected,
      upcoming: table.upcoming && table.upcoming.length ? table.upcoming : this.state.upcoming,
      status: table.status,
      shared: table.shared,
      votes: table.votes,
    }
    this.persist()
  }

  // Loads votes and housemates' edits; local edits that never reached the cloud are pushed first.
  refresh() {
    if (!this.refreshing) this.refreshing = this.runRefresh().finally(() => { this.refreshing = null })
    return this.refreshing
  }

  async runRefresh() {
    try {
      await authStore.init()
      await householdStore.init()
      this.rollover()
      if (this.state.dirty) await this.save()
      const revision = this.revision
      const data = await callCloud('dinner', 'getTonight')
      if (data.date !== this.state.date) return
      if (this.state.householdId && this.state.householdId !== data.householdId) this.state = emptyState()
      const recent = this.mergeRecent(data.recent)
      // A new phone, or a housemate's, plans before it learns what the household ate on previous days.
      const repeats = recent.some((record) => record.dishes.some((id) => this.state.dishes.includes(id)))
      // Someone at home may have decided yesterday, and the reminder already names the menu prepared back then.
      const upcoming = data.upcoming && data.upcoming.length && !this.state.dirty ? data.upcoming : this.state.upcoming
      const prepared = preparedFor(upcoming, data.date)
      const announced = prepared.length > 0 && prepared.join() !== this.preparedDishes().join()
      const outdated = !this.state.touched && (announced || (repeats && JSON.stringify(recent) !== JSON.stringify(this.state.recent)))
      this.state = {
        ...this.state,
        householdId: data.householdId,
        shareToken: this.state.shareToken || data.shareToken,
        recent,
        upcoming,
        planned: this.state.planned && !outdated,
      }
      if (data.table && !this.state.dirty && revision === this.revision) this.adoptTable(data.table)
      else this.persist()
      this.handleSourceChange()
      this.applyExclusions()
    } catch (error) {
      console.warn('dinner refresh failed', error)
      this.emit()
    }
  }

  // The household's decided menus win over what this phone merely showed on the same day.
  mergeRecent(remote) {
    const byDate = new Map(this.state.recent.concat(remote || []).map((record) => [record.date, record]))
    return Array.from(byDate.values()).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-RECENT_DAYS)
  }

  // Amounts for one dish as part of tonight's table, not as a stand-alone recipe.
  dishDetail(id) {
    const recipe = store.findRecipe(id)
    if (!recipe) return null
    const { omittedIds, omitNotice } = preferenceStore.recipeMeta(recipe)
    const menu = this.recipesOf(this.state.dishes)
    const slot = planner.classifyRecipe(recipe)
    const { servings } = this.state
    return {
      ...recipe,
      omitNotice,
      slotLabel: planner.SLOT_LABELS[slot],
      amountTitle: `今晚 ${slot === 'meal' ? planner.mealPortions(recipe, servings, menu) : servings} 人的用量`,
      ingredientsView: store.ingredientsView(planner.dishIngredients(recipe, servings, menu), omittedIds),
      steps: store.recipeSteps(recipe),
    }
  }

  view() {
    const { dishes, votes, status, shared, servings, dirty, planned, shareToken } = this.state
    const wantedBy = this.wantedBy()
    const menu = this.recipesOf(dishes)
    const decorate = (recipe) => {
      const slot = planner.classifyRecipe(recipe)
      const names = wantedBy[recipe.id] || []
      const mainIds = new Set(planner.mainIngredientIds(recipe))
      const { excludedBy, omitted, omittedIds } = preferenceStore.recipeMeta(recipe)
      return {
        id: recipe.id,
        name: recipe.name,
        time: recipe.time,
        imageFileId: recipe.imageFileId,
        catalogImageFileId: recipe.catalogImageFileId,
        slotLabel: planner.SLOT_LABELS[slot],
        portionText: slot === 'meal' && dishes.includes(recipe.id) ? `${planner.mealPortions(recipe, servings, menu)} 人份` : '',
        mainText: recipe.ingredients.filter((item) => mainIds.has(item[0]) && !omittedIds.includes(item[0])).map((item) => item[1]).slice(0, 3).join('、'),
        avoidText: excludedBy.length ? `有人忌口：${excludedBy.join('、')}` : omitted.length ? `别放${omitted.join('、')}（有人不吃）` : '',
        wantedCount: names.length,
        wantedText: names.length ? `${names.slice(0, 3).join('、')}${names.length > 3 ? `等 ${names.length} 人` : ''}想吃` : '',
      }
    }
    const decided = status === 'decided'
    const wanted = decided ? [] : this.recipesOf(Object.keys(wantedBy).filter((id) => !dishes.includes(id) && !this.isExcluded(id))).map(decorate).sort((a, b) => b.wantedCount - a.wantedCount)
    return {
      servings,
      shared,
      decided,
      planned,
      voterCount: votes.voterCount,
      dishes: menu.map(decorate),
      wanted,
      canFollowVotes: wanted.length > 0 && this.votedMenu().join() !== dishes.join(),
      canShare: Boolean(shareToken && dishes.length),
      recipesReady: store.recipes.length > 0,
      syncFailed: Boolean(dirty && this.syncError),
    }
  }
}

module.exports = { dinnerStore: new DinnerStore() }
