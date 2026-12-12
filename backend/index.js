'use strict';
const path = require('node:path');
const { openDatabase, seedDatabase } = require('./database');
const { createApp } = require('./app');

const root=path.join(__dirname,'..');
const dbPath=process.env.DB_PATH ? path.resolve(root,process.env.DB_PATH) : path.join(root,'data','university-chaos.sqlite');
const db=openDatabase(dbPath);
const seed=seedDatabase(db,path.join(root,'data'));
if(seed.seeded) console.log('Dataset seeded:',seed);
else console.log(`Database ready (${seed.users} users already present).`);
const app=createApp({db});
const port=Number(process.env.PORT||3000);
const server=app.listen(port,()=>{
  console.log(`\n  UNIVERSITY CHAOS is ready at http://localhost:${port}`);
  console.log('  SQLite:',dbPath);
  console.log('  Demo admin: ADMIN-001 / Admin@123');
  console.log('  Demo student: FA24-BCS-001 / Student@123\n');
});
function shutdown(){server.close(()=>{db.close();process.exit(0);});}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
