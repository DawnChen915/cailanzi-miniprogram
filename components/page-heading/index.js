Component({
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    actionLabel: { type: String, value: '' },
    actionVariant: { type: String, value: 'text' },
  },
  methods: {
    handleAction() { this.triggerEvent('action') },
  },
})
