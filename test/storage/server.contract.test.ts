// The storage contract run through the self-hosted server: the browser's client, over real HTTP, to a folder on disk.
import { budgetServer, PASSWORD } from '../support/budget-server';
import { storageContract } from '../support/storage-contract';

storageContract('the self-hosted server', async () => {
  const server = await budgetServer();
  const device = server.device();
  await device.account.signIn(PASSWORD);
  return { io: device.folder, root: server.root, cleanup: server.cleanup };
});
