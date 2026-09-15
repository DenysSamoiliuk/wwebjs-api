jest.mock('../src/sessions', () => ({ sessions: new Map() }))

const { sessions } = require('../src/sessions')
const { sendMessage } = require('../src/controllers/clientController')
const { sendMessage: sendChannelMessage } = require('../src/controllers/channelController')

const createResponse = () => {
  const res = {
    statusCode: 200,
    body: null,
    status (code) {
      this.statusCode = code
      return this
    },
    json (body) {
      this.body = body
      return this
    }
  }
  return res
}

const createRequest = (client) => {
  sessions.set('test', client)
  return {
    params: { sessionId: 'test' },
    body: { chatId: '123@c.us', contentType: 'string', content: 'Hello World!' }
  }
}

const sentMessage = { id: { id: 'ABCD', _serialized: 'true_123@c.us_ABCD' }, body: 'Hello World!' }

afterEach(() => sessions.clear())

// Clients keep the returned id to correlate the message later on, so a 200 that carries no
// message leaves them dereferencing undefined. Anything the library refuses to send has to
// come back as an error instead.
describe('POST /client/sendMessage', () => {
  it('returns the sent message', async () => {
    const req = createRequest({ sendMessage: async () => sentMessage })
    const res = createResponse()

    await sendMessage(req, res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ success: true, message: sentMessage })
  })

  it('fails instead of answering 200 without a message', async () => {
    const req = createRequest({ sendMessage: async () => undefined })
    const res = createResponse()

    await sendMessage(req, res)

    expect(res.statusCode).toBe(500)
    expect(res.body.success).toBe(false)
    expect(res.body.error).toMatch(/did not return the sent message/)
  })

  // A page reload drops the in-page patch, and the library then sends the message but hands back
  // nothing. Re-applying the patch on the way out keeps one missed `ready` from wedging every
  // later send in that session, which is what a whole morning of production looked like.
  it('re-applies the page patch so the next send is not broken too', async () => {
    const evaluated = []
    const req = createRequest({
      sendMessage: async () => undefined,
      pupPage: { evaluate: async (fn) => { evaluated.push(String(fn)); return {} } }
    })
    const res = createResponse()

    await sendMessage(req, res)

    expect(res.statusCode).toBe(500)
    expect(evaluated.some(source => source.includes('__wwebjsApiSerializedIds'))).toBe(true)
  })
})

describe('POST /channel/sendMessage', () => {
  const createChannelRequest = (chat) => {
    sessions.set('test', { getChatById: async () => chat })
    return {
      params: { sessionId: 'test' },
      body: { chatId: '123@newsletter', contentType: 'string', content: 'Hello World!' }
    }
  }

  it('returns the sent message', async () => {
    const req = createChannelRequest({ isChannel: true, sendMessage: async () => sentMessage })
    const res = createResponse()

    await sendChannelMessage(req, res)

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ success: true, message: sentMessage })
  })

  it('fails instead of answering 200 without a message', async () => {
    const req = createChannelRequest({ isChannel: true, sendMessage: async () => null })
    const res = createResponse()

    await sendChannelMessage(req, res)

    expect(res.statusCode).toBe(500)
    expect(res.body.success).toBe(false)
    expect(res.body.error).toMatch(/did not return the sent message/)
  })
})
