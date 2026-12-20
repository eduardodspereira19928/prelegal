// Stops every PreLegal service started by `npm start` or `npm run dev`.
import { stopService } from './process-manager.mjs';

for (const service of ['prelegal-web', 'prelegal-api']) {
  stopService(service);
}
