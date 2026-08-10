export const COVER_MODEL = 'gpt-image-2-2026-04-21'
export const COVER_PROMPT_VERSION = 'bright-home-kitchen-v2'
export const COVER_SIZE = '1536x1024'
export const COVER_QUALITY = 'medium'
export const COVER_OUTPUT_FORMAT = 'webp'
export const COVER_OUTPUT_COMPRESSION = 85

export const PILOT_RECIPE_IDS = [
  'tomato-egg',
  'kungpao-chicken',
  'lotus-rib-soup',
  'beef-noodle-soup',
  'pork-cabbage-dumpling',
  'cucumber-salad',
]

const VESSEL_DESCRIPTIONS = {
  'shallow-plate': 'Serve the dish on one warm off-white matte ceramic shallow plate. For a whole fish, use the same ceramic material in a simple oval serving plate.',
  'deep-bowl': 'Serve the dish in one warm off-white matte ceramic wide-rimmed deep bowl.',
  'flat-plate': 'Serve the dish on one warm off-white matte ceramic flat plate.',
}

// Each entry locks the visually important cooked state while ingredients continue to come from the recipe database.
export const RECIPE_VISUALS = {
  'tomato-egg': ['shallow-plate', 'Glossy soft yellow scrambled egg curds mixed with juicy cooked red tomato wedges, lightly sauced, with only a very small scallion garnish.'],
  'pepper-pork': ['shallow-plate', 'Tender thin pork strips stir-fried with crisp green pepper strips in a light savory glaze, visibly separate ingredients.'],
  'potato-chicken': ['shallow-plate', 'Braised chicken thigh chunks and golden potato cubes with a small amount of glossy brown sauce and a few green pepper pieces.'],
  'lettuce-garlic': ['shallow-plate', 'Quick-stir-fried bright green lettuce leaves with visible finely minced garlic, fresh and lightly glossy, not wilted into a dark mass.'],
  'mushroom-bokchoy': ['shallow-plate', 'Bright baby bok choy with sliced brown shiitake mushrooms and a light clear savory glaze.'],
  'cucumber-egg': ['shallow-plate', 'Pale green cucumber slices stir-fried with fluffy yellow scrambled egg pieces, clean and lightly glossy.'],
  'mapo-tofu': ['shallow-plate', 'Neat soft tofu cubes with a modest amount of minced pork in a red chili-bean sauce, slight red oil sheen and tiny scallion garnish.'],
  'kungpao-chicken': ['shallow-plate', 'Distinct diced chicken, roasted peanuts, dried red chilies and short scallion segments in a glossy amber-red sauce, not an indistinct stew.'],
  'twice-cooked-pork': ['shallow-plate', 'Thin curved slices of pork belly stir-fried with green garlic sprouts and red-green pepper pieces in a reddish fermented bean sauce.'],
  'sweet-sour-ribs': ['shallow-plate', 'Bite-sized pork rib pieces coated in a glossy amber-red sweet-and-sour glaze, no pineapple and no oversized garnish.'],
  'hand-torn-cabbage': ['shallow-plate', 'Hand-torn cabbage leaves with a few thin pork belly slices, garlic and small red chili pieces, wok-seared edges and light sheen.'],
  'di-san-xian': ['shallow-plate', 'Clearly recognizable eggplant chunks, golden potato pieces and green pepper pieces in a glossy brown garlic sauce.'],
  'garlic-water-spinach': ['shallow-plate', 'Vivid green water spinach stems and leaves quickly stir-fried with visible minced garlic, crisp and fresh.'],
  'zucchini-egg': ['shallow-plate', 'Thin pale-green zucchini slices with fluffy scrambled egg and a few softened red tomato pieces.'],
  'corn-rib-soup': ['deep-bowl', 'Clear light broth with pork rib pieces, bright yellow corn rounds and orange carrot chunks, clean surface and restrained scallion garnish.'],
  'tomato-beef-brisket': ['shallow-plate', 'Tender beef brisket chunks and softened tomato pieces in a thick red-orange tomato sauce, plated with only a shallow pool of sauce.'],
  'steamed-mandarin-fish': ['shallow-plate', 'One whole steamed mandarin fish with intact natural shape, thin ginger and scallion threads, a little soy-based sauce and no fried crust.'],
  'mushroom-chicken': ['shallow-plate', 'Silky steamed chicken thigh pieces with shiitake mushroom slices, ginger and a restrained scallion garnish, moist but not soupy.'],
  'braised-winter-melon': ['shallow-plate', 'Translucent pale winter melon chunks braised in a light brown sauce with a small scallion garnish.'],
  'steamed-egg-custard': ['deep-bowl', 'A perfectly smooth pale-golden steamed egg custard surface with a very small drizzle of light soy sauce and sesame oil.'],
  'fish-fragrant-eggplant': ['shallow-plate', 'Soft eggplant strips with a little minced pork in a glossy reddish-brown garlic and vinegar sauce, no fish present.'],
  'sour-spicy-potato': ['shallow-plate', 'Fine crisp pale potato shreds with dried red chili and a light vinegar sheen, not browned and not soft or mashed.'],
  'celery-pork': ['shallow-plate', 'Green celery batons stir-fried with tender thin pork slices in a light savory glaze.'],
  'cauliflower-pork': ['shallow-plate', 'Wok-seared cauliflower florets with thin pork belly slices, garlic and red-green pepper pieces, served without a metal dry-pot vessel.'],
  'bokchoy-tofu-soup': ['deep-bowl', 'Clear delicate broth with bright baby bok choy and clean white tofu cubes, with a tiny scallion garnish.'],
  'chive-egg': ['shallow-plate', 'Short vivid green Chinese chive pieces folded through fluffy yellow scrambled egg curds.'],
  'braised-pork': ['shallow-plate', 'Even cubes of pork belly with visible lean and fat layers, lacquered in a deep red-brown braising glaze.'],
  'cola-chicken-wings': ['shallow-plate', 'Whole chicken wing mid-joints evenly glazed in a glossy caramel-brown cola sauce with a little ginger, no soda can.'],
  'beer-duck': ['shallow-plate', 'Braised duck chunks with ginger and red-green pepper pieces in a glossy brown sauce, no bottle or beer glass.'],
  'cumin-beef': ['shallow-plate', 'Tender browned beef slices with onion, visible cumin seeds and a few green herb flecks, dry stir-fry rather than stew.'],
  'onion-beef': ['shallow-plate', 'Tender beef slices stir-fried with translucent onion wedges and green pepper pieces in a light brown glaze.'],
  'garlic-shrimp': ['shallow-plate', 'Whole cooked orange-red shrimp neatly arranged with abundant golden minced garlic and a restrained scallion garnish.'],
  'braised-hairtail': ['shallow-plate', 'Silver-skinned hairtail fish cut into short rectangular segments and braised in a glossy reddish-brown sauce with ginger and garlic.'],
  'steamed-sea-bass': ['shallow-plate', 'One whole steamed sea bass with intact white flesh, thin ginger and scallion threads and a little light soy sauce, no fried crust.'],
  'clam-egg-custard': ['deep-bowl', 'Smooth steamed egg custard with several opened clam shells arranged naturally on top and a tiny scallion garnish.'],
  'lotus-rib-soup': ['deep-bowl', 'Clear pale broth with pork rib pieces and thick lotus-root slices showing their characteristic holes, restrained ginger and scallion.'],
  'seaweed-egg-soup': ['deep-bowl', 'Clear broth with dark green-purple seaweed and delicate ribbons of yellow egg, clean surface and tiny scallion garnish.'],
  'tomato-tofu-soup': ['deep-bowl', 'Light red tomato broth with softened tomato wedges, white tofu cubes and delicate egg ribbons.'],
  'egg-fried-rice': ['flat-plate', 'Separate golden rice grains tossed with small scrambled egg pieces and finely sliced scallion, lightly glossy and not molded into a tower.'],
  'scallion-oil-noodles': ['deep-bowl', 'Neatly folded wheat noodles coated in a glossy dark scallion-soy oil with browned scallion strips, no soup broth.'],
  'beef-noodle-soup': ['deep-bowl', 'Amber beef broth with long wheat noodles, several tender beef brisket chunks and a small cluster of green bok choy.'],
  'pork-cabbage-dumpling': ['flat-plate', 'Eight to ten boiled crescent-shaped pork-and-cabbage dumplings with pale smooth wrappers, neatly arranged and not fried.'],
  wonton: ['deep-bowl', 'Clear broth containing delicate folded pork wontons with thin wrappers, a little seaweed and tiny scallion garnish.'],
  'century-egg-pork-congee': ['deep-bowl', 'Creamy white rice congee with recognizable dark century-egg pieces and fine lean-pork strips, restrained ginger and scallion.'],
  'cucumber-salad': ['shallow-plate', 'Irregular smashed cucumber chunks with crisp green skin, minced garlic and a light vinegar-sesame dressing, fresh and not cooked.'],
  'wood-ear-salad': ['shallow-plate', 'Glossy black wood-ear mushroom pieces with minced garlic and a few thin red chili rings in a light vinegar dressing.'],
  'potato-beef-stew': ['shallow-plate', 'Tender beef brisket chunks with golden potato and orange carrot pieces in a thick brown stew sauce, plated with a shallow pool of sauce.'],
  'bitter-melon-egg': ['shallow-plate', 'Thin ridged green bitter-melon half-moons stir-fried with fluffy yellow scrambled egg pieces.'],
  'yam-wood-ear': ['shallow-plate', 'Crisp white Chinese yam slices, glossy black wood-ear mushrooms and a few thin orange carrot slices in a very light glaze.'],
  'tomato-fish-fillet': ['shallow-plate', 'Tender white fish fillets in a rich red-orange fresh tomato sauce with softened tomato pieces, no whole fish and no fried crust.'],
}

const FIXED_STYLE_BLOCK = [
  'Use case: photorealistic-natural.',
  'Asset type: recipe catalog cover for a Chinese family kitchen mini program.',
  'Scene/backdrop: a clean pale warm-beige or light natural wood tabletop in a bright home kitchen; one small low-saturation sage-green linen napkin may sit softly near the far edge, never touching or covering the food.',
  'Style/medium: highly realistic Chinese home-cooking food photography, editorial but believable, never illustration, CGI, advertising poster, luxury restaurant plating or stock-photo collage.',
  'Composition/framing: landscape 3:2 frame, approximately 45-degree overhead three-quarter view, natural 50mm-lens perspective, medium depth of field; one dish centered and occupying about 70 percent of the image, with comfortable clean crop margin on every side.',
  'Lighting/mood: soft bright natural window light from the upper left, gentle warm tone, consistent neutral white balance, soft realistic shadow, inviting everyday lunch atmosphere.',
  'Color palette: warm off-white ceramic, pale beige and light wood neutrals, natural cooked-food colors, restrained saturation.',
  'Materials/textures: matte ceramic with subtle handmade texture, real food moisture and fibers, realistic cooked surfaces, no plastic-looking food.',
  'Text: none.',
  'Constraints: show exactly one complete cooked dish; the named food must be immediately recognizable; use only the listed main ingredients and the explicitly permitted garnish; keep the vessel fully visible and undistorted.',
  'Avoid: words, labels, logos, watermarks, hands, people, packaging, bottles, restaurant interiors, extra dishes, dipping bowls, chopsticks, forks, spoons, clutter, duplicated food, malformed tableware, raw ingredients, excessive garnish, flowers, steam that hides the food, dramatic dark lighting, black stone backgrounds.',
].join('\n')

function cleanIngredientName(value) {
  return String(value || '').replace(/[?？]+$/g, '').trim()
}

/** Builds the locked production prompt for one database recipe. */
export function buildRecipeCoverPrompt(recipe) {
  const visual = RECIPE_VISUALS[recipe._id]
  if (!visual) throw new Error(`缺少菜谱视觉配置：${recipe._id}`)
  const [vesselType, appearance] = visual
  const ingredients = (recipe.ingredients || []).map((item) => cleanIngredientName(item && item[1])).filter(Boolean)
  return [
    FIXED_STYLE_BLOCK,
    `Primary request: photograph the finished Chinese home-cooked dish “${recipe.name}” (${recipe._id}).`,
    `Ingredients used by the recipe: ${ingredients.join(', ')}. Seasonings must appear only as part of the cooked food, never as separate props or containers.`,
    `Dish-specific appearance: ${appearance}`,
    `Vessel system: ${VESSEL_DESCRIPTIONS[vesselType]}`,
    'Final invariant: do not reinterpret the dish, add a second serving, or introduce any clearly visible main ingredient not listed above.',
  ].join('\n')
}

/** Returns the configured vessel class for manifest generation and QA grouping. */
export function getRecipeVesselType(recipeId) {
  const visual = RECIPE_VISUALS[recipeId]
  if (!visual) throw new Error(`缺少菜谱视觉配置：${recipeId}`)
  return visual[0]
}
