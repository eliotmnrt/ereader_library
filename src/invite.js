// Creates an invitation from the command line, e.g. for the first admin:
//   docker compose exec app node src/invite.js --admin
import { createInvitation } from './auth.js';

const domainurl = process.env.DOMAIN_URL || 'http://localhost:3000';
const role = process.argv.includes('--admin') ? 'admin' : 'user';
const token = createInvitation(role);
console.log(`${role} invitation, valid 7 days: ${domainurl}/invite/${token}`);
