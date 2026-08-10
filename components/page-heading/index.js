Component({
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    actionLabel: { type: String, value: '' },
    actionIcon: { type: String, value: '' },
    actionAriaLabel: { type: String, value: '' },
    actionVariant: { type: String, value: 'text' },
    showIllustration: { type: Boolean, value: true },
  },
  methods: {
    handleAction() { this.triggerEvent('action') },
  },
})
