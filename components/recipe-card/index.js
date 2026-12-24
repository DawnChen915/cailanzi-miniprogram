Component({
  properties: {
    recipe: { type: Object, value: null },
  },
  data: { imageSource: '' },
  observers: {
    recipe(recipe) { this.setData({ imageSource: recipe && recipe.imageSource || '' }) },
  },
  methods: {
    openDetail() { this.triggerEvent('detail', { id: this.data.recipe.id }) },
    toggleSelected() { this.triggerEvent('select', { id: this.data.recipe.id }) },
    // Lets WXML use the bundled cover instead.
    handleImageError() { this.setData({ imageSource: '' }) },
  },
})
