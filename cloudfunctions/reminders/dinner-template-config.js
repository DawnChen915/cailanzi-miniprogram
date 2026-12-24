// Subscription template for “今晚吃什么”. It stays off until templateId and fields are filled in, because the
// template has to be picked in the WeChat console of the account that owns this mini program.
// A document at app_settings/dinner_reminder_template can override these values per cloud environment.
//
// `fields` must list every field of the chosen template. {menu} becomes the dish names and {date} becomes today,
// for example: { thing1: '{menu}', time2: '{date} 18:00', thing3: '点开看做法和买菜清单' }
module.exports = {
  templateId: '',
  fields: {},
  miniprogramState: 'formal',
}
