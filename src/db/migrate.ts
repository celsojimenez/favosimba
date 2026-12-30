import { getDatabase, getDatabaseUrl } from './index';

async function main() {
  const url = getDatabaseUrl();
  const { client } = await getDatabase();
  console.log(`Migraciones aplicadas correctamente en: ${url}`);
  client.close();
}

main().catch((err) => {
  console.error('Error aplicando migraciones:', err);
  process.exit(1);
});
