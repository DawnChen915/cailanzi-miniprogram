Component({
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    icon: { type: String, value: '' },
    actionLabel: { type: String, value: '' },
    actionIcon: { type: String, value: '' },
    actionAriaLabel: { type: String, value: '' },
  },
  methods: {
    handleAction() { this.triggerEvent('action') },
  },
})
