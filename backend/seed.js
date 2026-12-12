'use strict';
const path=require('node:path');
const {openDatabase,seedDatabase}=require('./database');
const root=path.join(__dirname,'..');
const dbPath=process.env.DB_PATH?path.resolve(root,process.env.DB_PATH):path.join(root,'data','university-chaos.sqlite');
const db=openDatabase(dbPath);
try{const result=seedDatabase(db,path.join(root,'data'));console.log(result.seeded?'Seed complete:':'Seed skipped:',result);}
finally{db.close();}
