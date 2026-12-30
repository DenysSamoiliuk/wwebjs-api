jest.mock('../src/sessions', () => ({ sessions: new Map() }))

const { sessions } = require('../src/sessions')
const { react, reactToMessage } = require('../src/controllers/messageController')

const message = (id) => ({ id: { id } })

// Stand-in for the page. `history` holds the pages of older messages the chat loads one after another.
const createPage = ({ msgs = [], history = [], loadEarlierMsgs, chat, send = async () => {} } = {}) => {
  const sent = []
  const loads = []
  const modules = {
    WAWebChatLoadMessages: { loadEarlierMsgs: loadEarlierMsgs || (async (options) => { loads.push(options); return history.shift() }) },
    WAWebSendReactionMsgAction: { sendReactionToMsg: async (...args) => { await send(); sent.push(args) } }
  }
  const window = {
    require: (name) => modules[name],
    WWebJS: { getChat: async () => chat === undefined ? { msgs: { getModelsArray: () => msgs } } : chat }
  }
  const client = {
    pupPage: {
      evaluate: async (pageFunction, ...args) => {
        global.window = window
        return await pageFunction(...args)
      }
    }
  }
  return { client, sent, loads }
}

afterEach(() => {
  sessions.clear()
  delete global.window
})

describe('reactToMessage', () => {
  it('reacts to a message that is already in the chat', async () => {
    const target = message('ABCD')
    const { client, sent, loads } = createPage({ msgs: [message('OTHER'), target] })

    expect(await reactToMessage(client, '123@c.us', 'ABCD', '👍')).toBe(true)
    expect(sent).toEqual([[target, '👍']])
    expect(loads).toHaveLength(0)
  })

  it('loads the history until it finds the message', async () => {
    const target = message('ABCD')
    const { client, sent, loads } = createPage({ history: [[message('1')], [message('2'), target], [message('3')]] })

    expect(await reactToMessage(client, '123@c.us', 'ABCD', '')).toBe(true)
    expect(sent).toEqual([[target, '']])
    expect(loads).toHaveLength(2)
  })

  it('finds the message when another search in the same chat has loaded it', async () => {
    const target = message('ABCD')
    const msgs = []
    const pages = [[message('1')], [target], [message('2')]]
    const { client, sent } = createPage({
      msgs,
      loadEarlierMsgs: async () => {
        const page = pages.shift()
        await new Promise((resolve) => setTimeout(resolve, 5))
        msgs.unshift(...(page || []))
        return page
      }
    })

    const found = await Promise.all(['👍', '🔥'].map((reaction) => reactToMessage(client, '123@c.us', 'ABCD', reaction)))
    expect(found).toEqual([true, true])
    expect(sent).toHaveLength(2)
  })

  it.each([
    ['the history has ended', { history: [[message('1')], []] }],
    ['there is no such chat', { chat: null }]
  ])('sends nothing when %s', async (_, page) => {
    const { client, sent } = createPage(page)

    expect(await reactToMessage(client, '123@c.us', 'ABCD', '👍')).toBe(false)
    expect(sent).toHaveLength(0)
  })

  it.each([
    ['endless', () => new Promise((resolve) => setTimeout(resolve, 5, [message('1')]))],
    ['stuck', () => new Promise(() => {})]
  ])('gives up on a history that is %s', async (_, loadEarlierMsgs) => {
    const { client, sent } = createPage({ loadEarlierMsgs })

    expect(await reactToMessage(client, '123@c.us', 'ABCD', '👍', 50)).toBe(false)
    expect(sent).toHaveLength(0)
  })
})

describe('POST /message/react', () => {
  const call = async (client, body) => {
    sessions.set('test', client)
    const res = { statusCode: 200, status (code) { this.statusCode = code; return this }, json (json) { this.body = json } }
    await react({ params: { sessionId: 'test' }, body: { chatId: '123@c.us', messageId: 'ABCD', ...body } }, res)
    return [res.statusCode, res.body]
  }

  it('answers success only for a reaction that was sent', async () => {
    const { client, sent } = createPage({ msgs: [message('ABCD')] })

    expect(await call(client, { reaction: '👍' })).toEqual([200, { success: true }])
    expect(await call(client, {})).toEqual([200, { success: true }])
    expect(sent.map(([, reaction]) => reaction)).toEqual(['👍', ''])
  })

  it('answers 404 when the message is not in the chat', async () => {
    const { client } = createPage()

    expect(await call(client, { reaction: '👍' })).toEqual([404, { success: false, error: 'Message not found' }])
  })

  it('answers 500 when the page fails to send', async () => {
    const { client } = createPage({ msgs: [message('ABCD')], send: async () => { throw new Error('t: t') } })

    expect(await call(client, { reaction: '👍' })).toEqual([500, { success: false, error: 't: t' }])
  })
})
