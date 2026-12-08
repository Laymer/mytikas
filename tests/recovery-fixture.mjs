import { createCipheriv } from 'node:crypto';
export const recoveryUser = '10000000-0000-0000-0000-000000000001';
export const recoveryMember = '10000000-0000-0000-0000-000000000002';
export const recoveryRemoved = '10000000-0000-0000-0000-000000000003';
export const recoveryPublicFile = '10000000-0000-0000-0000-000000000008';
export const recoveryPrivateFile = '10000000-0000-0000-0000-000000000009';
export function recoveryFixture(key) {
  const iv=Buffer.alloc(12,7), cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
  const mail={to:'recovery-only@example.test',subject:'Recovery fixture',text:'Private fixture token, never log'};
  const bytes=Buffer.concat([cipher.update(JSON.stringify(mail)),cipher.final()]);
  const payload=Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');
  return `
INSERT INTO users(id,email,password_hash,role,activation_exempt,auth_version,recovery_email)
 SELECT '${recoveryUser}','fixture.recovery@example.test',password_hash,'USER',true,7,'restored-mailbox@example.test' FROM users LIMIT 1;
INSERT INTO applications(id,user_id,character_name,character_key,status,class_override,armory_class)
 VALUES ('${recoveryMember}','${recoveryUser}','Recovery Member','recovery member','JOINED','MAGE','WARRIOR');
INSERT INTO users(id,email,password_hash,role,email_verified_at,auth_version)
 SELECT '10000000-0000-0000-0000-000000000004','removed.recovery@example.test',password_hash,'USER',now(),2 FROM users LIMIT 1;
INSERT INTO applications(id,user_id,character_name,character_key,status)
 VALUES ('${recoveryRemoved}','10000000-0000-0000-0000-000000000004','Removed Member','removed member','JOINED');
UPDATE applications SET status='REMOVED' WHERE id='${recoveryRemoved}';
INSERT INTO events(application_id,actor_id,from_status,to_status,method)
 VALUES ('${recoveryRemoved}','${recoveryUser}','JOINED','REMOVED','MANUAL'),
 ('${recoveryRemoved}','${recoveryUser}','REMOVED','JOINED','MANUAL'),
 ('${recoveryRemoved}','${recoveryUser}','JOINED','REMOVED','MANUAL');
UPDATE roster_slots SET application_id='${recoveryMember}' WHERE position=0;
UPDATE rosters SET revision=9;
INSERT INTO raid_agendas(user_id,time_zone) VALUES ('${recoveryUser}','America/New_York');
INSERT INTO raid_size_agendas(user_id,raid_size,revision,dated_hours) VALUES
 ('${recoveryUser}',10,2,'{[2026-12-02T05:00:00Z,2026-12-09T05:00:00Z)}'),
 ('${recoveryUser}',40,2,'{[2026-12-02T05:00:00Z,2026-12-09T05:00:00Z)}');
INSERT INTO raid_availability(user_id,raid_size,starts_at) VALUES
 ('${recoveryUser}',10,'2026-12-03T00:00:00Z'),('${recoveryUser}',10,'2026-12-03T00:15:00Z'),
 ('${recoveryUser}',40,'2026-12-03T00:00:00Z'),('${recoveryUser}',40,'2026-12-03T00:15:00Z');
UPDATE class_jobs SET attempts=3,available_at='2100-01-01',lease_token='10000000-0000-0000-0000-000000000005',lease_until='2100-01-02';
INSERT INTO email_tokens(id,user_id,purpose,digest,expires_at)
 VALUES ('10000000-0000-0000-0000-000000000006','${recoveryUser}','VERIFY',repeat('1',64),'2100-01-01'),
 ('10000000-0000-0000-0000-000000000007','${recoveryUser}','RESET',repeat('2',64),'2100-01-01');
INSERT INTO email_jobs(user_id,token_id,payload,expires_at,available_at,attempts)
 VALUES ('${recoveryUser}','10000000-0000-0000-0000-000000000006','${payload}','2100-01-01','2100-01-01',2);
INSERT INTO blacklist_reports(message_id,guild_id,channel_id,reporter_id,reported_at,character_name,character_key,reason)
 VALUES('501','502','503','504',now(),'Fixture Character','fixture character','Recovery fixture');
INSERT INTO blacklist_checkpoint VALUES('503','501');
INSERT INTO blacklist_checks(character_key,scan_day,result,present) VALUES('fixture character',current_date,'MATCH',true);
INSERT INTO blacklist_warnings(character_key,character_name,after_id) VALUES('fixture character','Fixture Character','501');
INSERT INTO addon_releases VALUES('0.0.1',now(),'Recovery fixture',repeat('0',64),decode('00ff','hex'));
INSERT INTO addon_files(id,uploaded_by,filename,visibility,notes,file_count,request_sha256,content)
 SELECT '${recoveryPublicFile}',id,'Public notes.txt','public','Recovery fixture',1,repeat('4',64),decode('68656c6c6f','hex') FROM users WHERE role='ADMIN' ORDER BY id LIMIT 1;
INSERT INTO addon_files(id,uploaded_by,filename,visibility,notes,file_count,request_sha256,content)
 SELECT '${recoveryPrivateFile}',id,'Members only.dat','private','Recovery fixture',1,repeat('5',64),decode('00ff8047','hex') FROM users WHERE role='ADMIN' ORDER BY id LIMIT 1;
INSERT INTO discord_links VALUES('${recoveryUser}','505','Recovery fixture');
INSERT INTO email_limits(key,attempts,reset_at) VALUES (repeat('3',64),3,'2100-01-01');
INSERT INTO sessions(sid,sess,expire) VALUES ('recovery-version-seven','{"userId":"${recoveryUser}","authVersion":7,"cookie":{"secure":true}}','2100-01-01');
`;
}
