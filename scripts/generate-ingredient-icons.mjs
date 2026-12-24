import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const miniProgramRoot = path.resolve(scriptDir, '..')
const iconDir = path.join(miniProgramRoot, 'assets', 'icons', 'ingredients')
const catalogPath = path.join(miniProgramRoot, 'utils', 'ingredient-icon-catalog.js')
const previewPath = path.resolve(miniProgramRoot, '..', 'docs', 'ingredient-icons-preview.html')

const categories = {
  vegetable: '蔬菜菌菇',
  fruit: '水果',
  meat: '肉蛋豆奶',
  aquatic: '水产',
  staple: '主食杂粮',
  seasoning: '调味与饮品',
}

const existing = [
  ['egg', '鸡蛋', 'meat', ['蛋', '土鸡蛋', '鸡蛋类']],
  ['tomato', '西红柿', 'vegetable', ['番茄', '番茄果']],
  ['potato', '土豆', 'vegetable', ['马铃薯']],
  ['green-pepper', '青椒', 'vegetable', ['甜椒', '柿子椒', '青红椒', '彩椒']],
  ['pork', '猪肉', 'meat', ['五花肉', '瘦肉', '里脊肉', '猪肉末', '肉末']],
  ['chicken', '鸡肉', 'meat', ['鸡腿', '鸡腿肉', '鸡胸肉', '鸡翅', '鸡翅根']],
  ['rice', '大米', 'staple', ['米', '粳米', '籼米']],
  ['cooking-oil', '食用油', 'seasoning', ['植物油', '花生油', '菜籽油', '玉米油', '调和油']],
  ['soy-sauce', '生抽', 'seasoning', ['酱油', '老抽', '味极鲜']],
  ['garlic', '大蒜', 'vegetable', ['蒜', '蒜头', '蒜瓣']],
  ['onion', '洋葱', 'vegetable', ['圆葱', '紫皮洋葱']],
  ['lettuce', '生菜', 'vegetable', ['球生菜', '罗马生菜', '油麦菜']],
].map(([file, title, category, aliases]) => ({ file, title, category, aliases, generated: false }))

const d = (file, title, category, kind, primary, secondary, aliases = []) => ({ file, title, category, kind, primary, secondary, aliases, generated: true })

const generated = [
  d('napa-cabbage', '白菜', 'vegetable', 'leafy', '#A8CE78', '#E8F3C9', ['大白菜', '娃娃菜']),
  d('cabbage', '包菜', 'vegetable', 'leafyRound', '#81B86A', '#CDE5B8', ['卷心菜', '圆白菜', '甘蓝']),
  d('carrot', '胡萝卜', 'vegetable', 'root', '#EF8C43', '#7EB56B', ['红萝卜']),
  d('radish', '白萝卜', 'vegetable', 'whiteRadish', '#F3F0DF', '#82B96C', ['萝卜']),
  d('sweet-potato', '红薯', 'vegetable', 'sweetPotato', '#B96E56', '#E5A07C', ['地瓜', '番薯']),
  d('taro', '芋头', 'vegetable', 'taro', '#B59A83', '#E2D4C4', ['芋艿']),
  d('yam', '山药', 'vegetable', 'yam', '#E9D8B8', '#FFF5DE', ['淮山']),
  d('eggplant', '茄子', 'vegetable', 'eggplant', '#7A5AA6', '#B798CF', ['紫茄子']),
  d('cucumber', '黄瓜', 'vegetable', 'cucumber', '#58A768', '#92CE86', ['青瓜']),
  d('bitter-melon', '苦瓜', 'vegetable', 'bitterMelon', '#65A95E', '#9FD286', ['凉瓜']),
  d('zucchini', '西葫芦', 'vegetable', 'zucchini', '#7DB968', '#C2DC91', ['角瓜']),
  d('winter-melon', '冬瓜', 'vegetable', 'winterMelon', '#74A984', '#D4E7C8', ['白瓜']),
  d('pumpkin', '南瓜', 'vegetable', 'pumpkin', '#E39A3F', '#F6C665', ['倭瓜']),
  d('lotus-root', '莲藕', 'vegetable', 'slice', '#D7B99D', '#F6E6D4', ['藕']),
  d('cauliflower', '花菜', 'vegetable', 'flower', '#F2EBCB', '#82B66A', ['菜花']),
  d('broccoli', '西兰花', 'vegetable', 'flower', '#5A9B5D', '#A8D17E', ['绿花菜']),
  d('celery', '芹菜', 'vegetable', 'celery', '#78B76C', '#B9D99A', ['西芹']),
  d('chives', '韭菜', 'vegetable', 'chives', '#4E9E5B', '#9ACC78', []),
  d('scallion', '小葱', 'vegetable', 'scallion', '#58A96A', '#E6F2DA', ['葱', '大葱', '香葱']),
  d('ginger', '生姜', 'vegetable', 'ginger', '#D7A65E', '#F0C982', ['姜', '老姜']),
  d('garlic-sprout', '蒜苗', 'vegetable', 'garlicSprout', '#5AA466', '#DDEBC5', ['青蒜']),
  d('spinach', '菠菜', 'vegetable', 'spinach', '#4F9D61', '#94CA7F', []),
  d('bok-choy', '小青菜', 'vegetable', 'bokChoy', '#65AA64', '#E1EFC9', ['青菜', '油菜', '上海青', '菜心']),
  d('water-spinach', '空心菜', 'vegetable', 'waterSpinach', '#54A263', '#A5D18A', ['通菜']),
  d('bean-sprout', '豆芽', 'vegetable', 'sprout', '#F0E3A6', '#9BC275', ['绿豆芽', '黄豆芽']),
  d('green-beans', '四季豆', 'vegetable', 'greenBeans', '#5FA464', '#A8CF7B', ['豆角', '芸豆']),
  d('peas', '豌豆', 'vegetable', 'pod', '#72AD5E', '#C2DC87', ['青豆', '荷兰豆']),
  d('asparagus', '芦笋', 'vegetable', 'asparagus', '#629C63', '#A9CC87', []),
  d('bamboo-shoot', '竹笋', 'vegetable', 'shoot', '#D2B574', '#F0D79B', ['春笋', '冬笋']),
  d('coriander', '香菜', 'vegetable', 'coriander', '#4D9D5C', '#8DC778', ['芫荽']),
  d('chili', '辣椒', 'vegetable', 'chili', '#DD5C4A', '#79AA63', ['红辣椒', '干辣椒', '小米辣', '朝天椒']),
  d('corn', '玉米', 'vegetable', 'corn', '#F0C84E', '#71A85E', ['甜玉米', '玉米棒']),
  d('mushroom', '香菇', 'vegetable', 'mushroom', '#A56F4B', '#E8C79F', ['蘑菇', '口蘑', '平菇', '金针菇', '杏鲍菇']),
  d('wood-ear', '木耳', 'vegetable', 'woodEar', '#5B473D', '#9C7961', ['黑木耳']),
  d('apple', '苹果', 'fruit', 'roundFruit', '#DF6254', '#7BAC63', ['红苹果', '青苹果']),
  d('banana', '香蕉', 'fruit', 'banana', '#F1C84B', '#FFF0A1', []),
  d('orange', '橙子', 'fruit', 'citrus', '#EE9B3B', '#79A960', ['橙', '柑橘', '橘子']),
  d('pear', '梨', 'fruit', 'pear', '#D8C96A', '#8BB26C', ['雪梨', '鸭梨']),
  d('grape', '葡萄', 'fruit', 'grape', '#8062A5', '#B59AD0', ['提子']),
  d('watermelon', '西瓜', 'fruit', 'watermelon', '#57A765', '#F16E68', []),
  d('strawberry', '草莓', 'fruit', 'strawberry', '#E85E57', '#7CB565', []),
  d('blueberry', '蓝莓', 'fruit', 'blueberry', '#6173A9', '#96A6D2', []),
  d('kiwi', '猕猴桃', 'fruit', 'kiwi', '#9ABD5E', '#E1E6A3', ['奇异果']),
  d('mango', '芒果', 'fruit', 'mango', '#F2B642', '#FFE083', []),
  d('peach', '桃子', 'fruit', 'peach', '#ED8C84', '#7EAE66', ['水蜜桃']),
  d('pineapple', '菠萝', 'fruit', 'pineapple', '#E9B949', '#6FA45C', ['凤梨']),
  d('lemon', '柠檬', 'fruit', 'lemon', '#F1D44F', '#FFF19A', []),
  d('cherry', '樱桃', 'fruit', 'cherry', '#D94E50', '#79A861', ['车厘子']),
  d('dragon-fruit', '火龙果', 'fruit', 'dragonFruit', '#E66A91', '#84B06A', []),
  d('coconut', '椰子', 'fruit', 'coconut', '#A8794F', '#DCC49D', []),
  d('beef', '牛肉', 'meat', 'meat', '#B85F55', '#F0B5A5', ['牛腩', '牛里脊', '牛肉片', '肥牛']),
  d('lamb', '羊肉', 'meat', 'lambChop', '#C77A65', '#F3C0AE', ['羊肉片', '羊排']),
  d('duck', '鸭肉', 'meat', 'duck', '#B9795B', '#E6B38F', ['鸭腿', '鸭胸']),
  d('ribs', '排骨', 'meat', 'ribs', '#D48779', '#F3BCAD', ['猪排骨']),
  d('tofu', '豆腐', 'meat', 'tofu', '#F5EBC7', '#D9C68D', ['嫩豆腐', '老豆腐', '北豆腐']),
  d('dried-tofu', '豆干', 'meat', 'driedTofu', '#D6A86C', '#F0CB92', ['香干', '豆腐干', '千张']),
  d('peanut', '花生米', 'meat', 'peanut', '#C88F58', '#EDC38C', ['花生']),
  d('soybean', '黄豆', 'meat', 'beans', '#D9BF5E', '#F0DE8A', ['大豆']),
  d('milk', '牛奶', 'meat', 'carton', '#F7F4E8', '#8CB6D3', ['纯牛奶']),
  d('yogurt', '酸奶', 'meat', 'cup', '#F7F0E5', '#D998A6', []),
  d('cheese', '奶酪', 'meat', 'cheese', '#EDC64F', '#FFE58A', ['芝士']),
  d('century-egg', '皮蛋', 'meat', 'egg', '#756A51', '#A89B75', ['松花蛋']),
  d('fish', '鱼', 'aquatic', 'fish', '#75A9B5', '#BBD7D9', ['鱼片', '鲈鱼', '鳜鱼', '草鱼', '鲫鱼', '鲤鱼']),
  d('belt-fish', '带鱼', 'aquatic', 'longFish', '#9AAEB4', '#D8E2E1', []),
  d('shrimp', '虾', 'aquatic', 'shrimp', '#E98B78', '#FFC3AD', ['大虾', '基围虾', '虾仁', '虾皮']),
  d('crab', '螃蟹', 'aquatic', 'crab', '#D86E54', '#F2A17E', ['大闸蟹']),
  d('clam', '蛤蜊', 'aquatic', 'clam', '#C9A987', '#E8D6B9', ['花蛤', '贝类']),
  d('squid', '鱿鱼', 'aquatic', 'squid', '#C7899D', '#E9B7C5', ['墨鱼', '乌贼']),
  d('salmon', '三文鱼', 'aquatic', 'salmon', '#EA806C', '#FFC0A7', ['鲑鱼']),
  d('seaweed', '紫菜', 'aquatic', 'seaweed', '#536F54', '#8BA17C', ['海苔', '海带']),
  d('cooked-rice', '米饭', 'staple', 'bowl', '#FFF7DA', '#D5AE72', []),
  d('noodles', '面条', 'staple', 'noodles', '#E9C36B', '#FFF0B2', ['挂面', '手擀面']),
  d('flour', '面粉', 'staple', 'flour', '#F2E7CB', '#D4B57B', ['小麦粉']),
  d('bread', '面包', 'staple', 'loaf', '#D99B5B', '#F2C788', ['吐司']),
  d('mantou', '馒头', 'staple', 'bun', '#F5EBD8', '#FFF9EE', ['花卷']),
  d('dumpling', '饺子', 'staple', 'dumpling', '#F1E2C4', '#FFF5DE', ['水饺']),
  d('dumpling-wrapper', '饺子皮', 'staple', 'roundWrapper', '#F0DFC0', '#FFF5DD', []),
  d('wonton-wrapper', '馄饨皮', 'staple', 'wrapper', '#E8D3A8', '#FFF0CE', []),
  d('oats', '燕麦', 'staple', 'oats', '#D2AD65', '#EDD08D', ['燕麦片']),
  d('millet', '小米', 'staple', 'millet', '#E1BC48', '#F4DC79', []),
  d('salt', '盐', 'seasoning', 'shaker', '#F7F6EE', '#B8C6C0', ['食盐']),
  d('sugar', '白糖', 'seasoning', 'sugar', '#F4F0DF', '#D5CFAE', ['糖', '砂糖', '冰糖']),
  d('starch', '淀粉', 'seasoning', 'starch', '#EFE6D2', '#D5C29A', ['生粉', '玉米淀粉']),
  d('vinegar', '香醋', 'seasoning', 'vinegarBottle', '#79503F', '#C58D63', ['醋', '陈醋', '米醋']),
  d('ketchup', '番茄酱', 'seasoning', 'squeezeBottle', '#D95D4F', '#F3A095', []),
  d('doubanjiang', '豆瓣酱', 'seasoning', 'beanSauce', '#A9543F', '#D98C68', []),
  d('chili-sauce', '香辣酱', 'seasoning', 'chiliJar', '#C44F42', '#E98A69', ['辣椒酱']),
  d('sesame-oil', '香油', 'seasoning', 'sesameOil', '#D89A3A', '#F0C15B', ['芝麻油']),
  d('cumin', '孜然粉', 'seasoning', 'spiceSpoon', '#B98B55', '#DFC08A', ['孜然']),
  d('black-pepper', '黑胡椒', 'seasoning', 'pepperGrinder', '#5B5148', '#A89B8E', ['胡椒粉', '黑胡椒粉']),
  d('sesame', '芝麻', 'seasoning', 'seedBowl', '#B89A72', '#E1D0B2', ['白芝麻', '黑芝麻']),
  d('cooking-wine', '料酒', 'seasoning', 'wineJug', '#B96D46', '#E5A16B', ['黄酒']),
  d('beer', '啤酒', 'seasoning', 'beerMug', '#E2B546', '#F5D976', []),
  d('cola', '可乐', 'seasoning', 'colaBottle', '#A84E45', '#E47A68', []),
]

const templates = {
  roundFruit: (p, s) => `<path d="M49 36c0 12-7.2 20-17 20s-17-8-17-20c0-10.8 7.5-17 17-17s17 6.2 17 17Z" fill="${p}"/><path d="M32 20c-1.5-5.2 1-9.4 6-11M33 18c4-3.2 8-2.8 11 .4" fill="none"/><path d="M21 31c1.6-4.2 5-6.8 9-7.5" stroke="${s}" fill="none"/>`,
  oval: (p, s) => `<path d="M51 31c0 13.8-9.2 25-21 25S13 47 13 34c0-13 8-24.5 21-25 10-.4 17 9.2 17 22Z" fill="${p}"/><path d="M33 12c2-3.8 5.1-5.6 9-5.8" fill="none"/><path d="M20 27c2-5 5.5-8.2 10.5-9.4" stroke="${s}" fill="none"/>`,
  root: (p, s) => `<path d="M26 17c7-2 14 2 15 10 1.4 10.6-7 23.5-16.5 29-5-9-7.7-23.5-3.7-32.2 1.2-2.8 3-5.2 5.2-6.8Z" fill="${p}"/><path d="M27 18c-2-5-6-7.6-11-8M29 17c2.8-4.8 7-6.8 12-6.3M25 31l8-2M23 40l6-2" fill="none"/><path d="M20 23c3-1.2 6-1.7 9-1.2" stroke="${s}" fill="none"/>`,
  long: (p, s) => `<path d="M39 9c8 1.5 11 9.5 8 18-3.7 10.7-11.2 21.8-21.8 28-6.7 3.8-13.8-2.8-10-9.5 6-10.8 15-18 17-29 1-5 3-8.1 6.8-7.5Z" fill="${p}"/><path d="M37 13c3.8 1 5.6 4.2 5.2 8M21 44c5.7-5 10.3-10.5 13.6-16.5" stroke="${s}" fill="none"/>`,
  leafy: (p, s) => `<path d="M31 55C17 49 10 38 14 25c9-1 15 2 18 9 2-9 8-14 17-15 5 15-2 29-18 36Z" fill="${p}"/><path d="M32 52V24M31 40l-10-8M33 36l9-8" fill="none"/><path d="M20 26c4 1 7 3 10 7" stroke="${s}" fill="none"/>`,
  leafyRound: (p, s) => `<path d="M32 10c5 0 8 3 9 7 6-1 11 4 10 10 5 3 5 10 1 14 1 7-5 12-11 11-4 6-13 6-17 0-7 1-12-5-11-11-5-4-4-12 2-15-1-7 6-11 12-9 1-4 3-7 5-7Z" fill="${p}"/><path d="M32 17v36M32 30l-10-7M32 39l12-9M32 46l-9 5" fill="none"/><circle cx="32" cy="34" r="11" fill="${s}" stroke="none" opacity=".24"/>`,
  melon: (p, s) => `<path d="M53 34c0 13-8.5 22-21 22s-21-9-21-22 8.5-22 21-22 21 9 21 22Z" fill="${p}"/><path d="M32 13c-5 8-5 34 0 42M20 17c-5 10-5 24 0 34M44 17c5 10 5 24 0 34" stroke="${s}" fill="none"/>`,
  pumpkin: (p, s) => `<path d="M52 36c0 12-8 20-20 20s-20-8-20-20 8-19 20-19 20 7 20 19Z" fill="${p}"/><path d="M32 18c-2-5 .5-8.5 5-10M32 20v34M23 20c-7 9-7 25 0 33M41 20c7 9 7 25 0 33" stroke="${s}" fill="none"/>`,
  slice: (p, s) => `<circle cx="32" cy="34" r="21" fill="${p}"/><circle cx="32" cy="34" r="11" fill="${s}" stroke="none"/><circle cx="32" cy="34" r="4" fill="#FFF8E9" stroke="none"/><path d="M32 23v7M32 38v7M21 34h7M36 34h7" fill="none"/>`,
  flower: (p, s) => `<path d="M29 55V33M35 55V33M31 44 21 37M33 43l10-7" fill="none"/><path d="M21 36c-7-1-10-8-6-13-2-7 6-12 12-9 4-7 14-5 15 3 8-1 11 8 6 13 1 7-7 11-12 7-4 5-12 4-15-1Z" fill="${p}"/><path d="M23 25c4-4 12-5 17-1" stroke="${s}" fill="none"/>`,
  stalk: (p, s) => `<path d="M20 55c4-15 7-30 7-45M31 55c1-17 2-33 1-46M42 55c-4-15-5-30-3-43" fill="none"/><path d="M27 24c-8-1-12-5-13-11 8-1 13 3 13 11ZM33 29c7-2 11-6 12-12-8 0-12 4-12 12Z" fill="${p}"/><path d="M17 51h29" stroke="${s}" fill="none"/>`,
  ginger: (p, s) => `<path d="M16 44c-5-5-2-13 5-14-4-7 3-14 10-10 2-8 12-9 16-2 7-2 12 6 8 12 6 4 3 13-4 14 1 7-8 11-13 6-5 8-16 5-16-3-2 0-4-1-6-3Z" fill="${p}"/><path d="M25 28c5 4 10 10 13 19M41 23c-1 7-5 13-11 18" stroke="${s}" fill="none"/>`,
  sprout: (p, s) => `<path d="M21 52c9-5 12-14 10-28M43 52c-9-5-12-14-10-28" fill="none"/><path d="M31 24c-8 1-13-3-14-10 8-2 14 2 14 10ZM33 25c8 0 13-4 14-11-8-1-14 3-14 11Z" fill="${s}"/><circle cx="20" cy="52" r="5" fill="${p}"/><circle cx="44" cy="52" r="5" fill="${p}"/>`,
  pod: (p, s) => `<path d="M11 40c12-18 29-25 43-20-1 16-17 30-37 30-4 0-7-6-6-10Z" fill="${p}"/><path d="M17 43c12-4 22-10 31-18" fill="none"/><circle cx="24" cy="39" r="4" fill="${s}" stroke="none"/><circle cx="34" cy="34" r="4" fill="${s}" stroke="none"/><circle cx="43" cy="28" r="4" fill="${s}" stroke="none"/>`,
  shoot: (p, s) => `<path d="M32 8 47 50c-8 7-22 7-30 0L32 8Z" fill="${p}"/><path d="m25 27 14-6M22 37l20-8M19 47l26-9" stroke="${s}" fill="none"/>`,
  chili: (p, s) => `<path d="M47 17c5 18-8 34-29 37-5 1-8-6-3-8 15-6 22-15 24-29h8Z" fill="${p}"/><path d="M40 18c-1-5 2-8 7-9" fill="none"/><path d="M20 47c8-3 14-8 18-15" stroke="${s}" fill="none"/>`,
  corn: (p, s) => `<path d="M22 13c13-4 23 6 21 20-1 10-6 19-11 24-7-3-13-13-14-25-1-9 0-16 4-19Z" fill="${p}"/><path d="M20 25c-7 7-7 18 2 28M43 25c7 7 7 18-2 28M24 22h16M21 30h21M22 38h18M25 46h12M31 16v37" stroke="${s}" fill="none"/>`,
  mushroom: (p, s) => `<path d="M24 36h16l3 18H21l3-18Z" fill="${s}"/><path d="M12 34c1-14 9-23 20-23s19 9 20 23H12Z" fill="${p}"/><path d="M20 28c3-6 8-9 14-10" stroke="${s}" fill="none"/>`,
  banana: (p, s) => `<path d="M15 18c5 20 18 30 36 23-3 10-12 15-23 12C15 49 8 37 10 24l5-6Z" fill="${p}"/><path d="M15 18c-1-4 1-7 5-8M17 25c6 12 16 18 29 16" stroke="${s}" fill="none"/>`,
  pear: (p, s) => `<path d="M32 18c4 7 15 10 16 22 1 10-6 16-16 16s-17-6-16-16c1-12 12-15 16-22Z" fill="${p}"/><path d="M32 18c-2-5 0-9 5-11M34 16c4-2 8-1 10 2" fill="none"/><path d="M22 38c1-5 4-8 8-10" stroke="${s}" fill="none"/>`,
  cluster: (p, s) => `<path d="M32 18c-1-5 2-9 7-10M31 18c-5-3-9-3-13 0" fill="none"/><g fill="${p}"><circle cx="23" cy="27" r="7"/><circle cx="34" cy="26" r="7"/><circle cx="43" cy="32" r="7"/><circle cx="28" cy="38" r="7"/><circle cx="39" cy="42" r="7"/><circle cx="31" cy="50" r="6"/></g><path d="M21 24c5-4 12-5 18-2" stroke="${s}" fill="none"/>`,
  strawberry: (p, s) => `<path d="M16 23c2 20 8 29 16 34 8-5 14-14 16-34H16Z" fill="${p}"/><path d="M18 23c4-8 10-9 14-3 4-6 10-5 14 3M24 32h.1M36 31h.1M29 43h.1M39 42h.1" fill="none"/><path d="M24 22c2-4 5-6 8-7 3 1 6 3 8 7" stroke="${s}" fill="none"/>`,
  pineapple: (p, s) => `<path d="M20 25h24l4 25c-8 8-24 8-32 0l4-25Z" fill="${p}"/><path d="M32 25c-2-8-7-13-14-15 8-2 13 1 14 8 1-7 6-10 14-8-7 2-12 7-14 15ZM20 31l25 18M44 31 19 49M19 38h27" stroke="${s}" fill="none"/>`,
  cherry: (p, s) => `<path d="M25 28c1-10 6-16 15-19M42 29c1-8 0-14-2-20" fill="none"/><circle cx="22" cy="39" r="11" fill="${p}"/><circle cx="43" cy="40" r="11" fill="${p}"/><path d="M16 35c2-3 5-5 8-5" stroke="${s}" fill="none"/>`,
  meat: (p, s) => `<path d="M13 24c6-11 20-16 31-10 10 5 12 17 6 27-6 10-19 16-30 12-11-4-13-18-7-29Z" fill="${p}"/><path d="M18 27c9 1 15 6 18 14 2 6 7 7 13 4" stroke="${s}" fill="none"/><circle cx="36" cy="28" r="5" fill="#FFF2E8"/>`,
  ribs: (p, s) => `<path d="M17 16c8 1 15 7 19 16 4 8 8 13 15 16-4 8-14 10-21 5-6-4-7-12-11-18-4-7-8-11-13-13l11-6Z" fill="${p}"/><path d="M18 22c8 5 12 11 15 20M26 18c7 5 11 11 14 19M34 20c6 5 9 10 12 16" stroke="${s}" fill="none"/>`,
  bird: (p, s) => `<path d="M36 17c9-2 17 5 17 14 0 11-9 20-19 20-8 0-13-6-12-13 1-6 7-8 9-13 1-4 2-7 5-8Z" fill="${p}"/><path d="m24 42-8 7M12 54l8-7" fill="none"/><path d="M37 24c5-1 9 2 10 6" stroke="${s}" fill="none"/>`,
  cube: (p, s) => `<path d="m14 25 18-10 18 10-18 10-18-10Z" fill="${s}"/><path d="M14 25v21l18 10V35L14 25Z" fill="${p}"/><path d="M50 25v21L32 56V35l18-10Z" fill="${s}" opacity=".8"/><path d="M20 30v13l8 5" fill="none"/>`,
  beans: (p, s) => `<ellipse cx="22" cy="35" rx="9" ry="13" transform="rotate(35 22 35)" fill="${p}"/><ellipse cx="42" cy="31" rx="9" ry="13" transform="rotate(-28 42 31)" fill="${s}"/><ellipse cx="37" cy="48" rx="8" ry="11" transform="rotate(18 37 48)" fill="${p}"/><path d="M18 30c3 0 6 2 8 5M38 26c3 1 5 3 6 6" fill="none"/>`,
  carton: (p, s) => `<path d="M22 15h20l6 10v31H16V25l6-10Z" fill="${p}"/><path d="m22 15 6-7h10l4 7M16 26h32M28 8v18" fill="none"/><path d="M24 34h16v14H24z" fill="${s}" stroke="none" opacity=".8"/>`,
  cup: (p, s) => `<path d="M18 21h28l-3 33H21l-3-33Z" fill="${p}"/><path d="M16 15h32v8H16z" fill="${s}"/><path d="M25 33c5-4 10-4 15 0-2 8-13 12-15 0Z" fill="${s}" stroke="none" opacity=".7"/>`,
  cheese: (p, s) => `<path d="m12 42 38-22v32H12V42Z" fill="${p}"/><path d="M12 42h38M27 35c0 4-6 4-6 0s6-4 6 0ZM43 42c0 5-7 5-7 0s7-5 7 0Z" fill="${s}"/>`,
  egg: (p, s) => `<path d="M48 40c0 10-7 17-16 17s-16-7-16-17c0-13 9-32 16-32s16 19 16 32Z" fill="${p}"/><ellipse cx="32" cy="40" rx="8" ry="9" fill="${s}" stroke="none"/>`,
  fish: (p, s) => `<path d="M48 19c-3 7-3 23 0 30-11 7-25 5-34-7-4-5-4-11 0-16 9-12 23-14 34-7Z" fill="${p}"/><path d="m48 24 10-8v16l-10-8ZM48 44l10 8V36l-10 8Z" fill="${s}"/><circle cx="22" cy="31" r="2" fill="#24563A" stroke="none"/><path d="M29 24c5 5 5 15 0 20" fill="none"/>`,
  longFish: (p, s) => `<path d="M9 37c10-16 28-22 46-14-7 18-25 27-46 20-3-1-3-4 0-6Z" fill="${p}"/><path d="m48 25 10-10v17l-10-7ZM22 31c8-4 16-5 25-4" stroke="${s}" fill="none"/><circle cx="16" cy="36" r="2" fill="#24563A" stroke="none"/>`,
  shrimp: (p, s) => `<path d="M48 18c8 13 1 30-13 34-11 3-23-3-25-14 10 5 20 1 23-7 2-6-1-11-6-15 8-3 16-2 21 2Z" fill="${p}"/><path d="M34 24c5 2 9 6 11 11M29 34l-8 10M23 31l-9 7M44 18l8-7M47 21l10-2" stroke="${s}" fill="none"/><circle cx="43" cy="21" r="2" fill="#24563A" stroke="none"/>`,
  crab: (p, s) => `<ellipse cx="32" cy="37" rx="17" ry="12" fill="${p}"/><path d="m18 31-9-7M46 31l9-7M17 38 7 6M47 38l7 6M22 47l-4 7M42 47l4 7M14 24c-5 2-7-3-4-7 4-4 8-1 7 3M50 24c5 2 7-3 4-7-4-4-8-1-7 3" stroke="${s}" fill="none"/><circle cx="26" cy="34" r="2" fill="#24563A" stroke="none"/><circle cx="38" cy="34" r="2" fill="#24563A" stroke="none"/>`,
  clam: (p, s) => `<path d="M11 42c2-16 10-27 21-27s19 11 21 27c-11 10-31 10-42 0Z" fill="${p}"/><path d="M32 17v29M21 20l6 27M43 20l-6 27M14 31l33 14M50 31 17 46" stroke="${s}" fill="none"/>`,
  squid: (p, s) => `<path d="M18 34c1-15 7-25 14-25s13 10 14 25c-7 6-21 6-28 0Z" fill="${p}"/><path d="M22 36c-3 9-3 15 1 19M29 37c-2 8-1 14 3 18M36 37c2 8 1 14-3 18M43 36c3 9 3 15-1 19" stroke="${s}" fill="none"/><circle cx="27" cy="28" r="2" fill="#24563A" stroke="none"/><circle cx="37" cy="28" r="2" fill="#24563A" stroke="none"/>`,
  seaweed: (p, s) => `<path d="M16 54c10-12 8-25 4-43 11 9 13 22 10 37 7-12 7-25 4-39 12 10 14 27 8 45H16Z" fill="${p}"/><path d="M22 45c2-9 2-18 0-27M36 46c3-10 3-20 1-30" stroke="${s}" fill="none"/>`,
  bowl: (p, s) => `<path d="M13 31h38c-1 14-8 23-19 23S14 45 13 31Z" fill="${s}"/><path d="M16 31c2-11 9-17 16-17s14 6 16 17H16Z" fill="${p}"/><path d="M21 26c3-4 7-6 11-6" fill="none"/>`,
  noodles: (p, s) => `<path d="M13 32h38c-1 14-8 22-19 22s-18-8-19-22Z" fill="${s}"/><path d="M18 31c4-8 24-8 28 0M22 14c-5 6 5 8 0 14M32 10c-5 7 5 10 0 18M42 14c-5 6 5 8 0 14" stroke="${p}" fill="none"/>`,
  bag: (p, s) => `<path d="M19 12h26l5 42H14l5-42Z" fill="${p}"/><path d="M19 20h27M22 31h20v14H22z" fill="${s}"/><path d="M27 38h10" fill="none"/>`,
  loaf: (p, s) => `<path d="M14 29c0-10 8-17 18-17s18 7 18 17v24H14V29Z" fill="${p}"/><path d="M24 19c4 4 5 8 4 13M36 17c4 4 5 8 4 13M14 34h36" stroke="${s}" fill="none"/>`,
  bun: (p, s) => `<path d="M12 41c0-14 8-25 20-25s20 11 20 25c0 9-8 14-20 14s-20-5-20-14Z" fill="${p}"/><path d="M24 23c-4 8-4 18 0 26M32 19v32M40 23c4 8 4 18 0 26" stroke="${s}" fill="none"/>`,
  dumpling: (p, s) => `<path d="M10 39c7-15 15-23 22-23s15 8 22 23c-6 13-38 13-44 0Z" fill="${p}"/><path d="M17 35c4 4 8 5 15 5s11-1 15-5M22 28l4 7M32 23v12M42 28l-4 7" stroke="${s}" fill="none"/>`,
  wrapper: (p, s) => `<path d="m13 28 23-14 16 17-23 15-16-18Z" fill="${p}"/><path d="m12 37 17 16 23-14M19 23l17 16" stroke="${s}" fill="none"/>`,
  grain: (p, s) => `<path d="M32 55V12M31 19c-8 1-12-3-12-9 7-1 12 2 12 9ZM33 27c8 1 12-3 12-9-7-1-12 2-12 9ZM31 36c-8 1-12-3-12-9 7-1 12 2 12 9ZM33 44c8 1 12-3 12-9-7-1-12 2-12 9Z" fill="${p}"/><path d="M24 54h16" stroke="${s}" fill="none"/>`,
  bottle: (p, s) => `<path d="M26 8h12v9h-12z" fill="${s}"/><path d="M23 17h18l5 9v29H18V26l5-9Z" fill="${p}"/><path d="M18 31h28M24 37h16v12H24z" fill="${s}" opacity=".65"/>`,
  jar: (p, s) => `<path d="M18 14h28v9H18z" fill="${s}"/><path d="M20 23h24l4 8v24H16V31l4-8Z" fill="${p}"/><path d="M22 34h20v13H22z" fill="${s}" opacity=".7"/><path d="M27 40h10" fill="none"/>`,
  shaker: (p, s) => `<path d="M20 20h24l4 35H16l4-35Z" fill="${p}"/><path d="M19 11h26v10H19z" fill="${s}"/><circle cx="25" cy="16" r="1.5" fill="#24563A" stroke="none"/><circle cx="32" cy="16" r="1.5" fill="#24563A" stroke="none"/><circle cx="39" cy="16" r="1.5" fill="#24563A" stroke="none"/><path d="M22 33h20" fill="none"/>`,
  can: (p, s) => `<path d="M20 10h24l3 46H17l3-46Z" fill="${p}"/><path d="M20 17h25M18 48h28M25 29h14v10H25z" fill="${s}"/><path d="M26 10c2-4 10-4 12 0" fill="none"/>`,
  whiteRadish: (p, s) => `<path d="M23 20c8-4 20 0 21 9 1 9-6 20-18 28-6-8-10-21-7-30 1-3 2-5 4-7Z" fill="${p}"/><path d="M25 21c-7-1-11-5-12-11 7-1 12 3 12 11ZM33 20c2-7 7-10 13-9-1 7-5 11-13 9Z" fill="${s}"/><path d="m27 36 8-2m-7 10 6-2" fill="none"/>`,
  sweetPotato: (p, s) => `<path d="M13 36c2-12 13-24 27-25 9 0 14 9 11 18-4 13-17 25-30 25-8 0-10-9-8-18Z" fill="${p}"/><path d="M23 24c5-5 11-7 17-7M20 38h.1M33 29h.1M40 42h.1M27 48h.1" stroke="${s}" fill="none"/>`,
  taro: (p, s) => `<path d="M18 27c3-11 12-18 22-14 9 4 12 15 8 25-4 11-13 19-23 17-10-2-11-16-7-28Z" fill="${p}"/><path d="M26 15c1-5 5-7 10-7M18 31l31 8M23 22l24 6M23 44l20 5" stroke="${s}" fill="none"/>`,
  yam: (p, s) => `<path d="M22 9c6-2 12 2 12 8 0 12-2 24 8 36-5 5-12 5-17 0-8-11-6-24-8-35-1-4 1-8 5-9Z" fill="${p}"/><path d="M23 17h7M21 27l11 2M22 39l13 3M28 49l8 1" stroke="${s}" fill="none"/>`,
  eggplant: (p, s) => `<path d="M27 18c12-2 23 7 21 19-2 13-14 21-29 18-8-2-9-12-2-16 8-5 10-11 10-21Z" fill="${p}"/><path d="M27 19c-3-5-1-9 4-11M24 20c5-5 11-5 16-1l-8 8-8-7Z" fill="${s}"/><path d="M22 42c6-3 10-8 11-14" stroke="${s}" fill="none"/>`,
  cucumber: (p, s) => `<path d="M10 38c0-9 8-15 18-16 9-1 17-5 25-11 4 5 4 11-1 16-9 9-22 17-34 18-5 0-8-3-8-7Z" fill="${p}"/><path d="M16 36c10-2 20-7 30-15M23 32h.1M34 27h.1M44 20h.1" stroke="${s}" fill="none"/>`,
  bitterMelon: (p, s) => `<path d="M10 40c0-6 5-10 10-12 11-4 20-11 29-19 6 4 7 11 2 16-8 9-20 17-33 21-4 1-8-2-8-6Z" fill="${p}"/><path d="M16 38c4-4 7 1 10-3s6 0 10-4 7-1 11-7M18 31l3 3m5-8 3 4m6-9 3 4m6-10 3 4" stroke="${s}" fill="none"/>`,
  zucchini: (p, s) => `<path d="M14 43c5-14 15-25 29-32 5 2 8 7 7 12-5 14-17 25-30 31-6 2-9-5-6-11Z" fill="${p}"/><path d="m43 12 7-4 4 6-5 8M21 46c7-10 14-18 24-25" stroke="${s}" fill="none"/>`,
  winterMelon: (p, s) => `<path d="M15 34c0-14 7-23 17-23s17 9 17 23-7 22-17 22-17-8-17-22Z" fill="${p}"/><path d="M24 14c-4 11-4 28 0 39M40 14c4 11 4 28 0 39M22 25h.1M42 31h.1M28 45h.1" stroke="${s}" fill="none"/>`,
  celery: (p, s) => `<path d="M21 55c6-16 6-30 4-43M32 55c2-17 1-33-1-45M43 55c-4-14-3-29 1-40" stroke="${p}" stroke-width="7" fill="none"/><path d="M24 23c-8-1-12-5-12-11 8-1 13 3 12 11ZM32 20c-4-7-2-12 4-15 5 6 3 12-4 15ZM42 24c7-2 11-6 12-12-8 0-12 4-12 12Z" fill="${s}"/>`,
  chives: (p, s) => `<path d="M20 52 14 11M26 52 24 8M32 52V10M38 52l4-43M44 52l8-38" stroke="${p}" stroke-width="3.5" fill="none"/><path d="M18 39h28l-2 8H20l-2-8Z" fill="${s}"/>`,
  scallion: (p, s) => `<path d="M20 45c3-12 4-24 3-36M32 45c1-13 1-25 0-37M44 45c-3-12-2-23 1-34" stroke="${p}" stroke-width="5" fill="none"/><path d="M15 51c0-5 4-9 8-9s7 4 7 9c-3 5-12 5-15 0ZM27 52c0-6 3-10 7-10s7 4 7 10c-3 5-11 5-14 0ZM38 51c0-5 3-9 7-9s7 4 7 9c-3 5-11 5-14 0Z" fill="${s}"/>`,
  garlicSprout: (p, s) => `<path d="M19 55c7-15 6-29 1-42M33 55c2-17 1-31-2-44M45 55c-5-15-3-28 4-39" stroke="${p}" stroke-width="4" fill="none"/><path d="M16 13c0-4 3-7 6-7s6 3 6 7c-3 4-9 4-12 0ZM43 16c0-4 3-7 6-7s6 3 6 7c-3 4-9 4-12 0Z" fill="${s}"/>`,
  spinach: (p, s) => `<path d="M31 55V25M31 39c-13 1-20-6-20-17 12-2 20 5 20 17ZM33 35c13-1 20-8 19-19-12-1-19 7-19 19ZM31 49c-9 1-15-4-16-12 9-1 15 4 16 12Z" fill="${p}"/><path d="M17 24c6 3 10 8 14 15M47 19c-6 4-10 9-14 16" stroke="${s}" fill="none"/>`,
  bokChoy: (p, s) => `<path d="M20 55c-2-10 0-21 6-31M44 55c2-10 0-21-6-31M32 55V22" stroke="${s}" stroke-width="8" fill="none"/><path d="M27 29c-11-1-17-8-16-18 11-1 18 6 16 18ZM37 28c11-2 17-9 15-19-11 0-17 8-15 19ZM32 23c-6-5-6-12 0-18 6 6 6 13 0 18Z" fill="${p}"/>`,
  waterSpinach: (p, s) => `<path d="M16 55c12-13 15-27 12-43M31 55c7-15 9-30 6-45M45 55c-2-15 0-28 7-39" stroke="${p}" stroke-width="3.5" fill="none"/><path d="M26 25c-8-1-13-6-14-13 8-1 14 4 14 13ZM36 29c8-1 13-6 14-13-8-1-14 4-14 13Z" fill="${s}"/><circle cx="31" cy="42" r="3" fill="#EDF4ED"/>`,
  asparagus: (p, s) => `<path d="M19 55V23M32 55V17M45 55V27" stroke="${p}" stroke-width="6" fill="none"/><path d="m14 24 5-15 5 15h-10Zm13-6 5-14 5 14H27Zm13 10 5-15 5 15H40Z" fill="${s}"/><path d="M17 35h5M30 30h5M42 40h6" fill="none"/>`,
  coriander: (p, s) => `<path d="M32 55V22M30 38 18 29M34 35l12-9M31 46l-10 2" fill="none"/><path d="M30 24c-7 3-13 0-14-6-7 0-9-7-5-11 6-3 11 0 12 5 5-4 12-1 12 5 6-5 14-1 13 6 6 1 7 9 1 12-7 1-12-3-13-8-1 5-2 10-6 14-5-2-8-7-6-13Z" fill="${p}"/><path d="M18 14c5 2 9 6 13 10" stroke="${s}" fill="none"/>`,
  citrus: (p, s) => `<circle cx="32" cy="35" r="20" fill="${p}"/><path d="M32 15c-1-5 2-8 7-9M35 16c5-3 10-2 13 2-5 4-10 3-13-2Z" fill="${s}"/><path d="M32 21v28M18 35h28M22 25l20 20M42 25 22 45" stroke="${s}" fill="none" opacity=".65"/>`,
  grape: (p, s) => `<path d="M31 19c0-6 3-10 9-12M30 18c-6-4-12-3-16 2 6 4 12 3 16-2Z" fill="${s}"/><g fill="${p}"><circle cx="21" cy="29" r="6"/><circle cx="32" cy="27" r="6"/><circle cx="43" cy="30" r="6"/><circle cx="26" cy="39" r="6"/><circle cx="38" cy="40" r="6"/><circle cx="32" cy="50" r="6"/></g><path d="M21 27c6-4 13-5 20-1" stroke="${s}" fill="none"/>`,
  watermelon: (p, s) => `<path d="M10 43c8-18 19-27 33-28 7 11 8 24 2 38-14 0-26-3-35-10Z" fill="${p}"/><path d="M13 41c10 6 21 9 33 9" stroke="${s}" stroke-width="6" fill="none"/><path d="M25 32h.1M35 27h.1M38 39h.1" stroke="#24563A" stroke-width="4" fill="none"/>`,
  blueberry: (p, s) => `<g fill="${p}"><circle cx="22" cy="38" r="11"/><circle cx="39" cy="34" r="12"/><circle cx="34" cy="49" r="9"/></g><path d="m19 28 3 4 4-4m10-6 3 5 5-4m-13 18 3 4 4-4" stroke="${s}" fill="none"/><path d="M26 25c3-8 9-12 17-12" fill="none"/>`,
  mango: (p, s) => `<path d="M47 16c8 12 3 30-9 38-8 6-20 2-22-8-3-13 7-29 21-35 4-2 8 1 10 5Z" fill="${p}"/><path d="M39 12c1-5 4-8 9-9M22 43c4-10 10-18 19-24" stroke="${s}" fill="none"/>`,
  peach: (p, s) => `<path d="M32 18c8-7 19-2 20 9 1 14-8 25-20 29-12-4-21-15-20-29 1-11 12-16 20-9Z" fill="${p}"/><path d="M32 20c6 11 5 23 0 34M31 18c-1-6 2-10 8-12M35 15c6-2 10 0 13 4" stroke="${s}" fill="none"/>`,
  lemon: (p, s) => `<path d="M11 34c5-2 7-7 9-12 4-9 16-12 24-6 8 6 8 18 1 25-6 6-13 9-21 8-5-1-9-5-13-3 2-4 2-8 0-12Z" fill="${p}"/><path d="M20 30c6-8 14-11 22-10M26 43c7-1 13-4 17-10" stroke="${s}" fill="none"/>`,
  dragonFruit: (p, s) => `<path d="M32 11c12 5 19 16 18 29-1 11-8 17-18 17s-17-6-18-17c-1-13 6-24 18-29Z" fill="${p}"/><path d="m23 21-8-3 5 9m22-6 8-3-5 9M18 36l-8 4 9 3m27-7 8 4-9 3M25 50l-2 8 8-4m8-4 2 8-8-4" fill="${s}"/><path d="M26 22c5 6 7 15 6 26" stroke="${s}" fill="none"/>`,
  coconut: (p, s) => `<path d="M12 35c0-13 9-23 20-23s20 10 20 23H12Z" fill="${p}"/><path d="M14 35h36c-2 13-9 21-18 21s-16-8-18-21Z" fill="${s}"/><path d="M19 36c2 9 7 14 13 14s11-5 13-14H19Z" fill="#FFF7E5"/><circle cx="25" cy="26" r="2" fill="#24563A" stroke="none"/><circle cx="33" cy="22" r="2" fill="#24563A" stroke="none"/><circle cx="40" cy="27" r="2" fill="#24563A" stroke="none"/>`,
  lambChop: (p, s) => `<path d="M20 23c7-9 22-10 29-1 7 9 2 23-9 28-10 5-24 0-26-10-1-6 1-12 6-17Z" fill="${p}"/><path d="m18 43-8 9M7 55l6-7" stroke="#F5E7D0" stroke-width="7" fill="none"/><path d="M23 28c6-5 15-5 21 0" stroke="${s}" fill="none"/>`,
  duck: (p, s) => `<path d="M39 16c10 0 17 8 15 18-2 11-13 20-24 19-9-1-13-9-9-16 3-5 10-6 12-12 1-4 2-9 6-9Z" fill="${p}"/><path d="M45 18c4-6 9-7 13-3-2 5-6 7-12 6M25 46l-9 7M12 56l7-7" stroke="${s}" fill="none"/><path d="M36 27c4-3 9-3 13 0" stroke="#F5D2A6" fill="none"/>`,
  tofu: (p, s) => `<path d="m12 29 18-10 17 9-18 10-17-9Z" fill="${p}"/><path d="M12 29v16l17 10V38L12 29Zm35-1v16L29 55V38l18-10Z" fill="${s}" opacity=".75"/><circle cx="24" cy="28" r="2" fill="#FFF9EA" stroke="none"/><circle cx="34" cy="31" r="2" fill="#FFF9EA" stroke="none"/>`,
  driedTofu: (p, s) => `<path d="m14 23 31-8 7 10-31 9-7-11Z" fill="${s}"/><path d="m12 32 32-7 8 10-32 8-8-11Z" fill="${p}"/><path d="m13 42 31-7 7 10-31 8-7-11Z" fill="${s}"/><path d="M22 37h18" fill="none"/>`,
  salmon: (p, s) => `<path d="M11 40c10-17 25-25 42-21l-8 29c-13 5-25 3-34-8Z" fill="${p}"/><path d="M19 37c8-6 17-10 27-11M18 44c9-5 17-8 27-9M35 20l10 28" stroke="${s}" fill="none"/><path d="M12 40c4 3 8 5 13 7" stroke="#FFF3E5" stroke-width="4" fill="none"/>`,
  flour: (p, s) => `<path d="M17 18h30l4 37H13l4-37Z" fill="${p}"/><path d="M17 25h31M25 43c5-6 10-10 15-13M31 48V31M30 36c-5 0-8-3-8-7 5-1 8 2 8 7Zm2 5c5 0 8-3 8-7-5-1-8 2-8 7Z" stroke="${s}" fill="none"/>`,
  oats: (p, s) => `<path d="M12 34h40c-1 14-8 22-20 22s-19-8-20-22Z" fill="${s}"/><path d="M16 34c3-12 29-12 32 0H16Z" fill="${p}"/><ellipse cx="24" cy="29" rx="5" ry="2" fill="#FFF0C2"/><ellipse cx="34" cy="25" rx="5" ry="2" fill="#FFF0C2"/><ellipse cx="41" cy="30" rx="4" ry="2" fill="#FFF0C2"/>`,
  millet: (p, s) => `<path d="M23 56c8-14 9-29 5-45M39 56c-5-15-4-29 3-42" fill="none"/><g fill="${p}" stroke="none"><circle cx="22" cy="18" r="4"/><circle cx="19" cy="27" r="4"/><circle cx="23" cy="36" r="4"/><circle cx="41" cy="21" r="4"/><circle cx="44" cy="30" r="4"/><circle cx="40" cy="39" r="4"/></g><path d="M17 54h30" stroke="${s}" fill="none"/>`,
  sugar: (p, s) => `<path d="M12 36h40c-1 13-8 20-20 20s-19-7-20-20Z" fill="${s}"/><path d="m18 33 10-10 10 10-10 10-10-10Zm18-5 9-9 9 9-9 9-9-9Z" fill="${p}"/><path d="m28 23 10 10m7-14 9 9" fill="none"/>`,
  starch: (p, s) => `<path d="M10 40h35c-2 10-8 16-18 16S12 50 10 40Z" fill="${s}"/><path d="M15 40c2-11 22-15 27 0H15Z" fill="${p}"/><path d="m35 29 18-15M48 13l8 7-18 15" fill="none"/>`,
  vinegarBottle: (p, s) => `<path d="M27 7h10v10H27z" fill="${s}"/><path d="M24 17h16l7 11-3 28H20l-3-28 7-11Z" fill="${p}"/><path d="M21 30h25M28 34h10v15H28zM40 22c8-1 11 8 5 12" fill="none"/>`,
  squeezeBottle: (p, s) => `<path d="m28 8 8 0 3 8H25l3-8Z" fill="${s}"/><path d="M22 16h20l5 13-4 27H21l-4-27 5-13Z" fill="${p}"/><path d="M22 30h20M27 37c4-4 8-4 12 0-1 7-11 9-12 0Z" fill="${s}"/>`,
  beanSauce: (p, s) => `<path d="M16 21h32v34H16z" fill="${p}"/><path d="M14 13h36v10H14z" fill="${s}"/><path d="M21 29h22v18H21z" fill="#F5D9B4"/><circle cx="27" cy="37" r="3" fill="${s}" stroke="none"/><circle cx="36" cy="34" r="3" fill="${s}" stroke="none"/><circle cx="38" cy="42" r="3" fill="${s}" stroke="none"/>`,
  chiliJar: (p, s) => `<path d="M16 21h32v34H16z" fill="${p}"/><path d="M14 13h36v10H14z" fill="${s}"/><path d="M21 29h22v18H21z" fill="#FFE0C8"/><path d="M27 42c8-2 11-6 12-12 4 7-1 14-12 15v-3Z" fill="${p}"/>`,
  sesameOil: (p, s) => `<path d="M27 7h10v9H27z" fill="${s}"/><path d="M24 16h16l4 10v28H20V26l4-10Z" fill="${p}"/><path d="M20 31h24M25 36h14v12H25z" fill="#FFF0C2"/><ellipse cx="30" cy="42" rx="2" ry="4" fill="${s}" stroke="none"/><ellipse cx="35" cy="42" rx="2" ry="4" fill="${s}" stroke="none"/>`,
  spiceSpoon: (p, s) => `<path d="m12 46 30-18" stroke="${s}" stroke-width="6" fill="none"/><ellipse cx="45" cy="26" rx="12" ry="9" transform="rotate(-28 45 26)" fill="${p}"/><path d="M38 24c5-2 9-2 14 0M17 44l8-5" fill="none"/>`,
  pepperGrinder: (p, s) => `<path d="M22 13c0-5 4-8 10-8s10 3 10 8l-4 8H26l-4-8Z" fill="${s}"/><path d="M25 21h14l5 31c-7 6-17 6-24 0l5-31Z" fill="${p}"/><path d="M22 42h20M27 30h10" fill="none"/>`,
  seedBowl: (p, s) => `<path d="M11 37h42c-2 12-9 19-21 19s-19-7-21-19Z" fill="${s}"/><g fill="${p}"><ellipse cx="21" cy="31" rx="3" ry="6" transform="rotate(-35 21 31)"/><ellipse cx="30" cy="28" rx="3" ry="6" transform="rotate(20 30 28)"/><ellipse cx="39" cy="31" rx="3" ry="6" transform="rotate(-15 39 31)"/><ellipse cx="46" cy="27" rx="3" ry="6" transform="rotate(35 46 27)"/></g>`,
  wineJug: (p, s) => `<path d="M22 13h18l4 10v30H18V23l4-10Z" fill="${p}"/><path d="M26 6h10v8H26zM18 29h26M43 24c12-2 13 17 1 18M25 35h12v12H25z" fill="${s}"/>`,
  beerMug: (p, s) => `<path d="M14 18h29v37H14z" fill="${p}"/><path d="M43 25h8c8 0 8 20 0 20h-8M18 27v20M28 27v20M38 27v20" fill="none"/><path d="M13 18c2-8 9-9 14-4 5-6 14-3 16 4H13Z" fill="#FFF4D2"/>`,
  colaBottle: (p, s) => `<path d="M27 6h10v9H27z" fill="${s}"/><path d="M25 15h14l4 9-3 8 4 22H20l4-22-3-8 4-9Z" fill="${p}"/><path d="M22 35h20v13H22z" fill="${s}"/><path d="M27 41h10" stroke="#FFE9E4" fill="none"/>`,
  greenBeans: (p, s) => `<path d="M11 43c10-2 15-8 20-16 5-9 12-13 22-13 1 8-4 15-12 19-10 5-14 15-25 17-5 1-8-3-5-7Z" fill="${p}"/><path d="M16 43c10-4 15-10 20-18 4-5 8-8 13-8" fill="none"/><circle cx="25" cy="39" r="3" fill="${s}" stroke="none"/><circle cx="34" cy="30" r="3" fill="${s}" stroke="none"/><circle cx="43" cy="23" r="3" fill="${s}" stroke="none"/>`,
  woodEar: (p, s) => `<path d="M19 51c-8-6-8-18-1-24-3-9 6-17 15-13 7-7 19-1 18 9 7 5 4 17-4 19-3 10-16 13-22 5-2 3-4 5-6 4Z" fill="${p}"/><path d="M25 42c-5-6-3-14 3-18 7-4 14 0 16 6M29 47c3-7 8-11 15-12" stroke="${s}" fill="none"/>`,
  kiwi: (p, s) => `<circle cx="32" cy="34" r="22" fill="${p}"/><ellipse cx="32" cy="34" rx="8" ry="10" fill="${s}" stroke="none"/><circle cx="32" cy="34" r="4" fill="#FFF7D5" stroke="none"/><g fill="#24563A" stroke="none"><ellipse cx="32" cy="18" rx="1.5" ry="3"/><ellipse cx="43" cy="23" rx="1.5" ry="3" transform="rotate(45 43 23)"/><ellipse cx="47" cy="35" rx="1.5" ry="3" transform="rotate(85 47 35)"/><ellipse cx="21" cy="23" rx="1.5" ry="3" transform="rotate(-45 21 23)"/><ellipse cx="17" cy="35" rx="1.5" ry="3" transform="rotate(-85 17 35)"/><ellipse cx="25" cy="48" rx="1.5" ry="3" transform="rotate(25 25 48)"/><ellipse cx="40" cy="47" rx="1.5" ry="3" transform="rotate(-25 40 47)"/></g>`,
  peanut: (p, s) => `<path d="M22 10c8-2 14 5 13 13 9-1 16 6 14 15-2 8-9 13-16 10-2 8-11 11-17 6-7-6-4-16 3-20-6-7-4-21 3-24Z" fill="${p}"/><path d="M25 16c4 5 4 11 0 17m14-5c-5 4-7 9-5 16M18 35c5 1 10 5 13 10M20 23l11 4M34 34l11 5" stroke="${s}" fill="none"/>`,
  roundWrapper: (p, s) => `<circle cx="29" cy="31" r="19" fill="${p}"/><circle cx="37" cy="38" r="18" fill="${s}"/><path d="M21 24c7-5 15-6 23-1M28 35c6-4 13-5 20-2" fill="none"/>`,
}

// Wraps template geometry in the shared icon viewBox, stroke, and accessibility title.
function svg(title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">\n  <title>${title}</title>\n  <g stroke="#24563A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</g>\n</svg>\n`
}

// Produces the runtime alias lookup so display code stays independent from the generation metadata.
function catalogSource(items) {
  const entries = []
  for (const item of items) {
    for (const name of [item.title, ...item.aliases]) entries.push(`  ${JSON.stringify(name)}: ${JSON.stringify(item.file)},`)
  }
  return `// Generated by scripts/generate-ingredient-icons.mjs. Edit the generator, then rerun it.\nconst ingredientIconNames = {\n${entries.join('\n')}\n}\n\nmodule.exports = { ingredientIconNames }\n`
}

// Builds a grouped local gallery for reviewing the complete set without adding a production page.
function previewSource(items) {
  const cards = Object.keys(categories).map((category) => {
    const categoryCards = items.filter((item) => item.category === category).map((item) => `<article class="card"><span class="mini" title="24px 小尺寸预览"><img src="../wechat-miniprogram/assets/icons/ingredients/${item.file}.svg" alt="" /></span><div class="icon-wrap"><img src="../wechat-miniprogram/assets/icons/ingredients/${item.file}.svg" alt="${item.title}" /></div><strong>${item.title}</strong><small>${item.file}.svg</small></article>`).join('\n')
    return `<section><h2>${categories[category]} <span>${items.filter((item) => item.category === category).length}</span></h2><div class="grid">${categoryCards}</div></section>`
  }).join('\n')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>菜篮子 · 食材图标库</title><style>:root{color:#1d251f;background:#f8faf7;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}*{box-sizing:border-box}body{max-width:1180px;margin:0 auto;padding:48px 28px 72px}header{margin-bottom:34px}h1{margin:0 0 8px;font-size:30px}p{margin:0;color:#667168;line-height:1.7}.tokens{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}.token{padding:8px 12px;border:1px solid #dfe7df;border-radius:999px;color:#42604a;background:#fff;font-size:13px}section{margin-top:34px}h2{margin:0 0 16px;font-size:20px}h2 span{color:#859087;font-size:13px;font-weight:500}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:14px}.card{position:relative;padding:17px;border:1px solid #e4e9e4;border-radius:18px;background:#fff;box-shadow:0 8px 24px rgba(39,69,47,.05)}.icon-wrap{width:70px;height:70px;display:grid;place-items:center;margin-bottom:12px;border-radius:20px;background:#edf4ed}.icon-wrap img{width:54px;height:54px}.mini{position:absolute;top:14px;right:14px;width:32px;height:32px;display:grid;place-items:center;border:1px solid #e4e9e4;border-radius:10px;background:#f8faf7}.mini img{width:24px;height:24px}strong,small{display:block}strong{margin-bottom:4px;font-size:15px}small{overflow:hidden;color:#859087;font-size:11px;text-overflow:ellipsis;white-space:nowrap}</style></head><body><header><h1>菜篮子 · 食材图标库</h1><p>共 ${items.length} 枚图标，覆盖当前菜谱库与家庭厨房高频食材。统一使用 64×64 画布、3px 深绿描边、圆角端点和低饱和配色；卡片右上角同步展示 24px 实际尺寸。</p><div class="tokens"><span class="token">${items.length} 枚 SVG</span><span class="token">画布 64×64</span><span class="token">描边 #24563A</span><span class="token">24px 小图检查</span><span class="token">透明背景</span></div></header>${cards}</body></html>\n`
}

fs.mkdirSync(iconDir, { recursive: true })
fs.mkdirSync(path.dirname(previewPath), { recursive: true })
for (const item of generated) {
  const template = templates[item.kind]
  if (!template) throw new Error(`Unknown icon template: ${item.kind}`)
  fs.writeFileSync(path.join(iconDir, `${item.file}.svg`), svg(item.title, template(item.primary, item.secondary)), 'utf8')
}
const allItems = [...existing, ...generated]
fs.writeFileSync(catalogPath, catalogSource(allItems), 'utf8')
fs.writeFileSync(previewPath, previewSource(allItems), 'utf8')

console.log(`Generated ${generated.length} SVG files and ${allItems.length} catalog entries.`)
