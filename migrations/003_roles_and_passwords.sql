-- ============================================================
-- Migration 003 — Set team roles + rotate passwords
-- Run in Supabase SQL Editor. Change the passwords below first!
-- ============================================================

-- Roles
update public.profiles set role = 'admin', full_name = 'Awais Anwar'
where id = (select id from auth.users where email = 'awais@buildyourvision.com');

update public.profiles set role = 'rep', full_name = 'Samad'
where id = (select id from auth.users where email = 'samad@buildyourvision.com');

update public.profiles set role = 'rep', full_name = 'Abubakar'
where id = (select id from auth.users where email = 'abubakar@buildyourvision.com');

-- Passwords — CHANGE THESE BEFORE RUNNING
update auth.users
set encrypted_password = crypt('CHANGE_SAMAD_PASSWORD_HERE', gen_salt('bf'))
where email = 'samad@buildyourvision.com';

update auth.users
set encrypted_password = crypt('CHANGE_ABUBAKAR_PASSWORD_HERE', gen_salt('bf'))
where email = 'abubakar@buildyourvision.com';

-- Optional: also change your own password
-- update auth.users
-- set encrypted_password = crypt('CHANGE_AWAIS_PASSWORD_HERE', gen_salt('bf'))
-- where email = 'awais@buildyourvision.com';

-- Verify
select u.email, p.full_name, p.role
from public.profiles p
join auth.users u on u.id = p.id
order by p.role, p.full_name;
