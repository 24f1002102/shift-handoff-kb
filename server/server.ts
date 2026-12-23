// MODIFIED from databricks/app-templates rag-chat (DB license, see LICENSE-DATABRICKS).
// Changes (Dec 2026): Shift Handoff KB schema, notes API, synthetic seed notes
// instead of Wikipedia, and the Quest 4 todo routes kept.
// diagnostics bootstrap: install crash/exception logging before any other import
import './diagnostics';
import { createApp, server, lakebase } from '@databricks/appkit';
import { setupChatRoutes } from './routes/chat-routes';
import { setupChatPersistenceRoutes } from './routes/chat-persistence-routes';
import { setupChatTables } from './lib/chat-store';
import { setupKbTables } from './lib/kb-store';
import { seedKbIfEmpty, recolorSeedTags } from './lib/kb-seed';
import { setupNotesRoutes } from './routes/notes-routes';
import { setupSampleLakebaseRoutes } from './routes/lakebase/todo-routes';
import { protectServer } from './security';

createApp({
  plugins: [lakebase(), server()],
  async onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      app.disable('x-powered-by');
    });
    await setupKbTables(appkit);
    await setupChatTables(appkit);
    await setupSampleLakebaseRoutes(appkit);
    setupNotesRoutes(appkit);
    setupChatRoutes(appkit);
    setupChatPersistenceRoutes(appkit);
    void seedKbIfEmpty(appkit)
      .then(() => recolorSeedTags(appkit))
      .catch((e) => console.warn('[kb] seed failed:', (e as Error).message));
  },
})
  .then((appkit) => protectServer(appkit.server.getServer()))
  .catch(console.error);
