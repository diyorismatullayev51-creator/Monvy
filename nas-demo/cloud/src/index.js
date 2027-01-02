'use strict';
const { Feed } = require('../../feed.js'), { Store } = require('./store.js'), { run } = require('./pass.js'), { api } = require('./api.js'), { Socket } = require('./socket.js');
const answer = api();
module.exports = {
  fetch: (req, env) => answer(req, env.DB ? new Store(env.DB) : null),
  async scheduled(_, env) {
    if (!env.DB) throw new Error('Нет привязки D1 с именем DB');
    const r = await run({ store: new Store(env.DB), open: () => new Feed({ WS: Socket, timeout: 8e3 }), enabled: env.NAS_DEMO_ENABLED === '1' });
    console.log('nas-demo', r);
  },
};
