Component({
  properties: {
    recipe: { type: Object, value: null },
    featured: { type: Boolean, value: false },
  },
  data: { imageSource: '' },
  observers: {
    recipe(recipe) { this.setData({ imageSource: recipe && (recipe.imageSource || recipe.catalogImageSource) || '' }) },
  },
  methods: {
    openDetail() { this.triggerEvent('detail', { id: this.data.recipe.id }) },
    toggleSelected() { this.triggerEvent('select', { id: this.data.recipe.id }) },
    toggleWish() { this.triggerEvent('wish', { id: this.data.recipe.id }) },
    // Falls back from a household image to the catalog image, then lets WXML use the curated local cover.
    handleImageError() {
      const recipe = this.data.recipe || {}
      const catalogImage = recipe.catalogImageSource || ''
      this.setData({ imageSource: this.data.imageSource !== catalogImage ? catalogImage : '' })
    },
  },
})
