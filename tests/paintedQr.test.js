const { getPaintedQr } = require('../src/utils')

const code = '2@ref,noise,identity,secret,1'
const link = `https://wa.me/settings/linked_devices#${code}`

// `painted` is what the page shows at each look, the last value stays
const clientOf = (painted, Cmd = {}) => {
  const triggerRefreshQR = jest.fn()
  global.window = { require: (name) => ({ WAWebCmd: { Cmd }, WAWebBackendEventBus: { BackendEventBus: { triggerRefreshQR } } })[name] }
  global.document = {
    querySelector: () => {
      const value = painted.length > 1 ? painted.shift() : painted[0]
      return value ? { getAttribute: () => value } : null
    }
  }
  return { Cmd, triggerRefreshQR, pupPage: { evaluate: async (fn, ...args) => fn(...args) } }
}

afterEach(() => {
  delete global.window
  delete global.document
})

describe('getPaintedQr', () => {
  it('answers with the link the page paints around the code', async () => {
    expect(await getPaintedQr(clientOf([link]), code)).toBe(link)
  })

  it('waits until the page paints this code and not the one before it', async () => {
    expect(await getPaintedQr(clientOf([null, 'https://wa.me/settings/linked_devices#2@old', link]), code)).toBe(link)
  })

  it('takes the keys of the page: after an expiry the library joins the new code with the old keys', async () => {
    const renewed = 'https://wa.me/settings/linked_devices#2@ref,noise2,identity2,secret2,1'
    expect(await getPaintedQr(clientOf([renewed]), code)).toBe(renewed)
  })

  it('keeps the code of the library when the page shows none or does not answer', async () => {
    expect(await getPaintedQr(clientOf([null]), code)).toBe(code)
    expect(await getPaintedQr({ pupPage: { evaluate: async () => { throw new Error('Target closed') } } }, code)).toBe(code)
  })

  it('gives the library back the function that asks for a new code', async () => {
    const client = clientOf([link])
    await getPaintedQr(client, code)
    client.Cmd.refreshQR()
    expect(client.triggerRefreshQR).toHaveBeenCalledTimes(1)
  })

  it('leaves the function alone while the page still has it', async () => {
    const refreshQR = jest.fn()
    const client = clientOf([link], { refreshQR })
    await getPaintedQr(client, code)
    expect(client.Cmd.refreshQR).toBe(refreshQR)
  })
})
