import { createInterface } from 'node:readline';
import { realServer } from '../tools/real-server';

const server = await realServer();
const session = async (route: string, body: unknown) => console.log(JSON.stringify((await server.call('POST', route, body)).body));
console.log(`url ${server.url}\nport ${server.port}\ncode ${await server.code()}\ncommands: code, chat <text>, label <session> <name>, restart, quit`);

for await (const line of createInterface({ input: process.stdin })) {
  const [command, ...rest] = line.trim().split(' ');
  if (command === 'quit') break;
  if (command === 'code') console.log(await server.code());
  else if (command === 'chat') console.log((await server.newChat(rest.join(' ') || undefined)).name);
  else if (command === 'label') await session('claude-label', { session: rest[0], label: rest.slice(1).join(' ') });
  else if (command === 'restart') {
    await server.stop();
    await server.start();
    console.log('restarted');
  }
}

await server.close();
