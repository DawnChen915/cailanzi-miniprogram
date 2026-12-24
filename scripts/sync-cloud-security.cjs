// Copies cloudfunctions/_shared into every cloud function, because each one is deployed on its own.
// With --check it changes nothing and fails when a function is unprotected or a copy is out of date.
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '../cloudfunctions')
const check = process.argv.includes('--check')
const functions = fs.readdirSync(root).filter((name) => name !== '_shared' && fs.existsSync(path.join(root, name, 'index.js')))
const problems = []
let copies = 0

functions.forEach((name) => {
  const code = fs.readFileSync(path.join(root, name, 'index.js'), 'utf8')
  if (!code.includes(`security.guard(OPENID, '${name}', event.action, event)`)) problems.push(`${name} 没有接入限流`)
  ;['security', 'uploads'].filter((module) => code.includes(`require('./${module}')`)).forEach((module) => {
    const source = fs.readFileSync(path.join(root, '_shared', `${module}.js`))
    const target = path.join(root, name, `${module}.js`)
    if (!check) fs.writeFileSync(target, source)
    else if (!fs.existsSync(target) || !source.equals(fs.readFileSync(target))) problems.push(`${name}/${module}.js 和 _shared 里的不一致`)
    copies += 1
  })
})

if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
} else console.log(`${check ? '检查通过' : '已同步'}：${functions.length} 个云函数，${copies} 份保护代码`)
