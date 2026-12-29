import { z } from 'zod';
import { migrateDatabase } from './database.ts';

const url = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env.DATABASE_URL);

await migrateDatabase(url);
console.log('Migraciones aplicadas.');
