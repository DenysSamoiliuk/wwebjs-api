jest.mock('../src/sessions', () => ({ sessions: new Map() }))

const { sessions } = require('../src/sessions')
const { edit, deleteMessage } = require('../src/controllers/messageController')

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

afterEach(() => {
  sessions.clear()
  delete global.window
})

// Message.edit() resolves to null instead of throwing when it cannot edit the message
// (not sent by us, or the edit window has expired), so a caller that trusts a 200 never learns.
describe('POST /message/edit', () => {
  const call = async (client, body) => {
    sessions.set('test', client)
    const res = createResponse()
    await edit({ params: { sessionId: 'test' }, body: { chatId: '123@c.us', messageId: 'ABCD', content: 'new text', ...body } }, res)
    return res
  }

  it('answers success when the message was edited', async () => {
    const edited = { id: { id: 'ABCD' }, body: 'new text' }
    const chat = { fetchMessages: async () => [{ edit: async () => edited }] }
    const client = { getChatById: async () => chat }

    const res = await call(client, {})

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ success: true, message: edited })
  })

  it('fails instead of answering success when the library could not edit the message', async () => {
    const chat = { fetchMessages: async () => [{ edit: async () => null }] }
    const client = { getChatById: async () => chat }

    const res = await call(client, {})

    expect(res.statusCode).toBe(500)
    expect(res.body).toEqual({ success: false, error: 'Message could not be edited' })
  })

  it('answers 500 when the message is not found', async () => {
    const chat = { fetchMessages: async () => [] }
    const client = { getChatById: async () => chat }

    const res = await call(client, {})

    expect(res.statusCode).toBe(500)
    expect(res.body).toEqual({ success: false, error: 'Message not found' })
  })
})

// Message.delete(true) silently falls back to a local-only delete, with no error and no return value,
// when revocation for everyone is no longer possible. The capability check below is the only way to notice.
describe('POST /message/delete', () => {
  const createClient = ({ msgs = [], deleteResult } = {}) => {
    const deleted = []
    const modules = {
      WAWebMsgActionCapability: {
        canSenderRevokeMsg: (msg) => msg.canSenderRevoke === true,
        canAdminRevokeMsg: (msg) => msg.canAdminRevoke === true
      }
    }
    const window = {
      require: (name) => modules[name],
      WWebJS: { getChat: async () => ({ msgs: { getModelsArray: () => msgs } }) }
    }
    const message = {
      id: { id: 'ABCD' },
      delete: async (everyone, clearMedia) => {
        deleted.push({ everyone, clearMedia })
        return deleteResult
      }
    }
    const chat = { fetchMessages: async () => [message] }
    const client = {
      getChatById: async () => chat,
      pupPage: {
        evaluate: async (pageFunction, ...args) => {
          global.window = window
          return await pageFunction(...args)
        }
      }
    }
    return { client, deleted }
  }

  const call = async (client, body) => {
    sessions.set('test', client)
    const res = createResponse()
    await deleteMessage({ params: { sessionId: 'test' }, body: { chatId: '123@c.us', messageId: 'ABCD', ...body } }, res)
    return res
  }

  it('deletes for everyone when the message can still be revoked', async () => {
    const { client, deleted } = createClient({ msgs: [{ id: { id: 'ABCD' }, canSenderRevoke: true }] })

    const res = await call(client, { everyone: true })

    expect(res.statusCode).toBe(200)
    expect(res.body).toEqual({ success: true, result: undefined })
    expect(deleted).toEqual([{ everyone: true, clearMedia: true }])
  })

  it('an admin may revoke even when the sender could not', async () => {
    const { client, deleted } = createClient({ msgs: [{ id: { id: 'ABCD' }, canSenderRevoke: false, canAdminRevoke: true }] })

    const res = await call(client, { everyone: true })

    expect(res.statusCode).toBe(200)
    expect(deleted).toEqual([{ everyone: true, clearMedia: true }])
  })

  it('fails instead of answering success when the message can no longer be revoked for everyone', async () => {
    const { client, deleted } = createClient({ msgs: [{ id: { id: 'ABCD' }, canSenderRevoke: false, canAdminRevoke: false }] })

    const res = await call(client, { everyone: true })

    expect(res.statusCode).toBe(500)
    expect(res.body).toEqual({ success: false, error: 'Message can no longer be deleted for everyone' })
    expect(deleted).toHaveLength(0)
  })

  it('fails when the message to revoke is not even in the live chat', async () => {
    const { client, deleted } = createClient({ msgs: [] })

    const res = await call(client, { everyone: true })

    expect(res.statusCode).toBe(500)
    expect(deleted).toHaveLength(0)
  })

  it('deletes for ourselves only without checking revocability', async () => {
    const { client, deleted } = createClient({ msgs: [] })

    const res = await call(client, { everyone: false })

    expect(res.statusCode).toBe(200)
    expect(deleted).toEqual([{ everyone: false, clearMedia: true }])
  })
})
