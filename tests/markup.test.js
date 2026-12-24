const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { ROOT } = require('./helpers')
const { FakeCloud } = require('./fake-cloud')
const { Phone } = require('./phone')

const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'))
const components = fs.readdirSync(path.join(ROOT, 'components')).map((name) => `components/${name}/index`).concat('custom-tab-bar/index')
const exists = (file) => fs.existsSync(path.join(ROOT, file))

// WeChat ignores a tap whose handler is missing, so a renamed method would otherwise fail silently.
test('模板里绑定的方法、引用的图片和组件都存在', () => {
  const phone = new Phone(new FakeCloud(), 'nobody')
  app.pages.concat(components).forEach((name) => {
    const markup = fs.readFileSync(path.join(ROOT, `${name}.wxml`), 'utf8')
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, `${name}.json`), 'utf8'))
    phone.load(`${name}.js`)
    const { definition } = phone.modules.get(path.join(ROOT, `${name}.js`))
    const methods = { ...definition, ...definition.methods }
    for (const [, handler] of markup.matchAll(/\s(?:bind|catch):?\w+="([^"{]+)"/g)) assert.equal(typeof methods[handler], 'function', `${name}.wxml 绑定了不存在的 ${handler}`)
    for (const [, image] of markup.matchAll(/src="(\/assets\/[^"{]+)"/g)) assert.ok(exists(image), `${name}.wxml 引用了不存在的 ${image}`)
    for (const [, tag] of markup.matchAll(/<([a-z]+-[a-z-]+)/g)) assert.ok(tag === 'scroll-view' || (config.usingComponents || {})[tag], `${name}.wxml 没有声明组件 ${tag}`)
    Object.values(config.usingComponents || {}).forEach((component) => assert.ok(exists(`${component}.js`), `${name}.json 引用了不存在的 ${component}`))
  })
})

test('底部导航和 app.json 一致，switchTab 只跳导航页', () => {
  const tabs = app.tabBar.list.map((item) => item.pagePath)
  const phone = new Phone(new FakeCloud(), 'nobody')
  phone.load('custom-tab-bar/index.js')
  const { data } = phone.modules.get(path.join(ROOT, 'custom-tab-bar/index.js')).definition
  assert.deepEqual(data.tabs.map((tab) => [tab.pagePath, tab.label]), app.tabBar.list.map((item) => [`/${item.pagePath}`, item.text]))
  app.pages.forEach((name) => {
    const source = fs.readFileSync(path.join(ROOT, `${name}.js`), 'utf8')
    for (const [, method, target] of source.matchAll(/wx\.(switchTab|navigateTo)\(\{ url: '\/([\w/]+)/g)) {
      assert.ok(app.pages.includes(target), `${name}.js 跳到了不存在的 ${target}`)
      assert.equal(tabs.includes(target), method === 'switchTab', `${name}.js 用 ${method} 跳 ${target}`)
    }
    const index = source.match(/updateTabBar\(this, (\d)/)
    if (index) assert.equal(tabs[Number(index[1])], name)
  })
})
