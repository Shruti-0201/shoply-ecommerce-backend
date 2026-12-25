import { assertLiveQaDatabase, loadAndVerifyQaEnv } from './qa-db-guard.js';

// Override environment synchronously before any test module imports AppModule
loadAndVerifyQaEnv();

beforeAll(async () => {
  await assertLiveQaDatabase();
});
