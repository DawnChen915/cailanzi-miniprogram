Component({
  properties: {
    recipe: { type: Object, value: null },
  },
  methods: {
    openDetail() { this.triggerEvent('detail', { id: this.data.recipe.id }) },
    toggleSelected() { this.triggerEvent('select', { id: this.data.recipe.id }) },
  },
})
