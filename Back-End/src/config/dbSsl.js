// TLS for hosted MySQL servers that require it (TiDB Cloud and the like).
// On when DB_SSL=true, or automatically for a *.tidbcloud.com host; DB_SSL=false turns it off.
// Shared by src/config/database.js, database/init.js and database/seed.js.
function sslOptions(urlOrHost) {
  const flag = String(process.env.DB_SSL || '').toLowerCase();
  if (flag === 'false' || flag === '0') return {};

  let host = urlOrHost || '';
  try {
    host = new URL(urlOrHost).hostname;
  } catch {
    // not a URL: already a host name
  }

  if (flag === 'true' || flag === '1' || /\.tidbcloud\.com$/i.test(host)) {
    return { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } };
  }
  return {};
}

module.exports = { sslOptions };
