// Where the scheduled job's files are read from. This is the one setting:
// the data branch, which raw.githubusercontent.com serves to any origin. On
// the bench, the job's committed samples beside the page: './job/samples/'.
export const DATA_URL = 'https://raw.githubusercontent.com/moonlockwood/pages/data/internet-weather/';

/** One of the job's files (routing.json, outages.json, countries.json), revalidated against the cache. */
export async function readJobFile(name) {
  const response = await fetch(new URL(name, DATA_URL), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return response.json();
}
