const { patchOutgoingMediaId } = require('../src/utils')

// Stand-in for the page: the send action records what it was handed, and the Msg model reads its
// id the way the WhatsApp Web model base does - the private `__x_id` storage wins over `id`,
// which is what makes a media send throw `Data passed to getter ... but got undefined`.
const createFakeWindow = () => {
  const sent = []
  const modules = {
    WAWebSendMsgChatAction: {
      addAndSendMsgToChat: (chat, message) => {
        sent.push(message)
        return ['msgPromise', 'sendResultPromise']
      }
    }
  }

  return {
    sent,
    require: (name) => {
      if (!modules[name]) { throw new Error(`module ${name} is not available`) }
      return modules[name]
    }
  }
}

const createFakeClient = (fakeWindow) => ({
  pupPage: {
    evaluate: async (pageFunction, ...args) => {
      global.window = fakeWindow
      try {
        return await pageFunction(...args)
      } finally {
        delete global.window
      }
    }
  }
})

// What `WWebJS.sendMessage` builds: the real key first, then the MediaData model spread over it,
// which drags the model's own `__x_id` along.
const outgoingMediaMessage = () => ({
  id: { _serialized: 'true_123@c.us_ABCD' },
  __x_id: undefined,
  type: 'image',
  filehash: 'abc'
})

const readModelId = (message) => (
  Object.prototype.hasOwnProperty.call(message, '__x_id') ? message.__x_id : message.id
)

describe('patchOutgoingMediaId', () => {
  it('strips the media model id so the message keeps its own key', async () => {
    const fakeWindow = createFakeWindow()

    const result = await patchOutgoingMediaId(createFakeClient(fakeWindow))
    expect(result).toEqual({ applied: true })

    const message = outgoingMediaMessage()
    expect(readModelId(message)).toBeUndefined()

    fakeWindow.require('WAWebSendMsgChatAction').addAndSendMsgToChat({ id: 'chat' }, message)

    expect(fakeWindow.sent).toHaveLength(1)
    expect(readModelId(fakeWindow.sent[0])).toEqual({ _serialized: 'true_123@c.us_ABCD' })
    expect(fakeWindow.sent[0].type).toBe('image')
  })

  it('is applied once per page, so a second ready does not stack wrappers', async () => {
    const fakeWindow = createFakeWindow()
    const client = createFakeClient(fakeWindow)

    await patchOutgoingMediaId(client)
    const wrapped = fakeWindow.require('WAWebSendMsgChatAction').addAndSendMsgToChat

    expect(await patchOutgoingMediaId(client)).toEqual({ applied: false, reason: 'already applied' })
    expect(fakeWindow.require('WAWebSendMsgChatAction').addAndSendMsgToChat).toBe(wrapped)
  })

  it('reports a build that no longer exposes the send action instead of throwing', async () => {
    const fakeWindow = createFakeWindow()
    delete fakeWindow.require('WAWebSendMsgChatAction').addAndSendMsgToChat

    expect(await patchOutgoingMediaId(createFakeClient(fakeWindow))).toEqual({
      applied: false,
      reason: 'addAndSendMsgToChat is not a function'
    })
  })
})
