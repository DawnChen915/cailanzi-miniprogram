// A complete meal already has its staple, protein and vegetables. Before it joins a full table, asks whether tonight is
// only this meal. Resolves to 'only', 'keep', or '' when the question was dismissed.
function askMealChoice(name) {
  return new Promise((resolve) => {
    wx.showModal({
      title: '这是完整一餐',
      content: `“${name}”有菜也有主食，今晚可以只吃它。如果留着其他菜，它只按一个人的量准备。`,
      confirmText: '只吃它',
      cancelText: '都留着',
      success: ({ confirm, cancel }) => resolve(confirm ? 'only' : cancel ? 'keep' : ''),
      fail: () => resolve(''),
    })
  })
}

module.exports = { askMealChoice }
