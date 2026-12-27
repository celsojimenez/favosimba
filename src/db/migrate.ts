import { getDatabase, getDatabasePath } from './index';

const dbPath = getDatabasePath();
const { sqlite } = getDatabase();
console.log(`Migraciones aplicadas correctamente en: ${dbPath}`);
sqlite.close();
