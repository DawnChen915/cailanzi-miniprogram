const fs = require('node:fs')
const path = require('node:path')
const cheerio = require('cheerio')
const { outlineStroke } = require('outline-stroke')
const svgpath = require('svgpath')

const projectRoot = path.resolve(__dirname, '..', '..')
const sourceDir = path.join(projectRoot, 'assets', 'icons', 'ingredients')
const outputDir = path.join(projectRoot, 'assets', 'icons', 'ingredients-iconfont')

const presentationAttributes = [
  'fill',
  'fill-rule',
  'fill-opacity',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'opacity',
]

/** Parse an inline SVG style declaration into presentation attributes. */
function parseStyle(style = '') {
  return Object.fromEntries(
    style
      .split(';')
      .map((declaration) => declaration.trim())
      .filter(Boolean)
      .map((declaration) => {
        const separator = declaration.indexOf(':')
        return separator === -1
          ? [declaration, '']
          : [declaration.slice(0, separator).trim(), declaration.slice(separator + 1).trim()]
      }),
  )
}

/** Resolve inherited paint attributes and write them directly on drawable nodes. */
function flattenPresentation($, node, inherited = {}) {
  if (node.type !== 'tag') return

  const $node = $(node)
  const ownStyle = parseStyle($node.attr('style'))
  const resolved = { ...inherited }

  for (const attribute of presentationAttributes) {
    const value = ownStyle[attribute] ?? $node.attr(attribute)
    if (value !== undefined) resolved[attribute] = value
  }

  const tagName = node.tagName.toLowerCase()
  const isDrawable = ['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'].includes(tagName)

  if (isDrawable) {
    for (const attribute of presentationAttributes) {
      if (resolved[attribute] !== undefined) $node.attr(attribute, resolved[attribute])
    }
    $node.removeAttr('style')
  }

  for (const child of [...(node.children || [])]) {
    flattenPresentation($, child, resolved)
  }
}

function number(value, fallback = 0) {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function ellipsePath(cx, cy, rx, ry) {
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`
}

function rectPath(x, y, width, height, rx, ry) {
  const radiusX = Math.min(Math.max(rx, 0), width / 2)
  const radiusY = Math.min(Math.max(ry, 0), height / 2)
  if (!radiusX && !radiusY) return `M ${x} ${y} H ${x + width} V ${y + height} H ${x} Z`

  return [
    `M ${x + radiusX} ${y}`,
    `H ${x + width - radiusX}`,
    `A ${radiusX} ${radiusY} 0 0 1 ${x + width} ${y + radiusY}`,
    `V ${y + height - radiusY}`,
    `A ${radiusX} ${radiusY} 0 0 1 ${x + width - radiusX} ${y + height}`,
    `H ${x + radiusX}`,
    `A ${radiusX} ${radiusY} 0 0 1 ${x} ${y + height - radiusY}`,
    `V ${y + radiusY}`,
    `A ${radiusX} ${radiusY} 0 0 1 ${x + radiusX} ${y}`,
    'Z',
  ].join(' ')
}

/** Convert SVG basic shapes to paths while preserving their resolved paint attributes. */
function basicShapeToPath($, element) {
  const $element = $(element)
  const tagName = element.tagName.toLowerCase()
  if (tagName === 'path') return $element

  let d
  if (tagName === 'circle') {
    const cx = number($element.attr('cx'))
    const cy = number($element.attr('cy'))
    const radius = number($element.attr('r'))
    d = ellipsePath(cx, cy, radius, radius)
  } else if (tagName === 'ellipse') {
    d = ellipsePath(
      number($element.attr('cx')),
      number($element.attr('cy')),
      number($element.attr('rx')),
      number($element.attr('ry')),
    )
  } else if (tagName === 'rect') {
    const width = number($element.attr('width'))
    const height = number($element.attr('height'))
    const rxValue = $element.attr('rx')
    const ryValue = $element.attr('ry')
    const rx = number(rxValue ?? ryValue)
    const ry = number(ryValue ?? rxValue)
    d = rectPath(number($element.attr('x')), number($element.attr('y')), width, height, rx, ry)
  } else if (tagName === 'line') {
    d = `M ${number($element.attr('x1'))} ${number($element.attr('y1'))} L ${number($element.attr('x2'))} ${number($element.attr('y2'))}`
  } else {
    const points = ($element.attr('points') || '').trim().replace(/\s+/g, ' ')
    d = points ? `M ${points}${tagName === 'polygon' ? ' Z' : ''}` : ''
  }

  const attributes = { ...element.attribs, d }
  for (const attribute of ['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'points']) {
    delete attributes[attribute]
  }

  const $path = $('<path/>').attr(attributes)
  $element.replaceWith($path)
  return $path
}

/** Expand one SVG path's centerline stroke into a closed, filled outline. */
function outlinePathData(pathData, strokeWidth, linecap, linejoin) {
  const absolutePath = svgpath(pathData).abs().unshort().toString()
  const subpaths = absolutePath.match(/M[^M]*/g) || []

  return subpaths.map((subpath) => outlineStroke(subpath, {
      width: strokeWidth,
      linecap: linecap || 'butt',
      linejoin: linejoin || 'miter',
    }))
}

function removeStrokeAttributes($element) {
  for (const attribute of Object.keys($element.get(0).attribs)) {
    if (attribute.startsWith('stroke')) $element.removeAttr(attribute)
  }
}

/** Keep the original fill and layer its expanded stroke above it, matching SVG paint order. */
function expandStroke($, element, fileName) {
  const $element = $(element)
  const stroke = $element.attr('stroke')
  const strokeWidth = number($element.attr('stroke-width'), 1)
  const fill = $element.attr('fill')

  if (!stroke || stroke === 'none' || strokeWidth <= 0) {
    removeStrokeAttributes($element)
    if (fill === 'none') $element.remove()
    return
  }

  let outlinedPaths
  try {
    outlinedPaths = outlinePathData(
      $element.attr('d'),
      strokeWidth,
      $element.attr('stroke-linecap'),
      $element.attr('stroke-linejoin'),
    )
  } catch (error) {
    throw new Error(`${fileName}: failed to expand path '${$element.attr('d')}': ${error.message}`)
  }

  const strokeOpacity = $element.attr('stroke-opacity')
  const outlines = outlinedPaths.map((outlinedData) => {
    const outlineAttributes = {
      d: outlinedData,
      fill: stroke,
      'fill-rule': 'evenodd',
    }
    for (const attribute of ['transform', 'opacity']) {
      const value = $element.attr(attribute)
      if (value !== undefined) outlineAttributes[attribute] = value
    }
    if (strokeOpacity !== undefined) outlineAttributes['fill-opacity'] = strokeOpacity
    return $('<path/>').attr(outlineAttributes)
  })
  removeStrokeAttributes($element)

  if (!fill || fill === 'none') {
    let $cursor = outlines.shift()
    $element.replaceWith($cursor)
    for (const $outline of outlines) {
      $cursor.after($outline)
      $cursor = $outline
    }
  } else {
    let $cursor = $element
    for (const $outline of outlines) {
      $cursor.after($outline)
      $cursor = $outline
    }
  }
}

function convertSvg(source, fileName) {
  const $ = cheerio.load(source, { xml: { xmlMode: true, decodeEntities: false } })
  const svg = $('svg').get(0)
  if (!svg) throw new Error(`${fileName}: missing <svg> root`)

  flattenPresentation($, svg)
  $('path, circle, ellipse, rect, line, polyline, polygon').each((_, element) => {
    basicShapeToPath($, element)
  })
  $('path').each((_, element) => expandStroke($, element, fileName))

  $('g').each((_, group) => {
    const $group = $(group)
    $group.replaceWith($group.contents())
  })

  const $svg = $('svg')
  $svg.removeAttr('fill').removeAttr('width').removeAttr('height')
  for (const element of $('*').toArray()) {
    const $element = $(element)
    for (const attribute of Object.keys(element.attribs || {})) {
      if (attribute.startsWith('stroke')) $element.removeAttr(attribute)
    }
  }

  return `${$.xml()}\n`
}

function main() {
  fs.mkdirSync(outputDir, { recursive: true })
  for (const fileName of fs.readdirSync(outputDir)) {
    if (fileName.endsWith('.svg')) fs.unlinkSync(path.join(outputDir, fileName))
  }

  const fileNames = fs.readdirSync(sourceDir).filter((fileName) => fileName.endsWith('.svg')).sort()
  for (const fileName of fileNames) {
    const source = fs.readFileSync(path.join(sourceDir, fileName), 'utf8')
    fs.writeFileSync(path.join(outputDir, fileName), convertSvg(source, fileName), 'utf8')
  }

  console.log(`Generated ${fileNames.length} Iconfont-compatible SVG files in ${outputDir}`)
}

main()
