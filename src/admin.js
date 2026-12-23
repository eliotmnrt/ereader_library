import express from 'express';
import { db } from './db.js';
import { createInvitation } from './auth.js';

export const router = express.Router();

router.get('/', (req, res) => {
  const users = db.prepare(`
    SELECT users.*, COUNT(books.id) AS book_count, COALESCE(SUM(books.size_bytes), 0) AS used
    FROM users LEFT JOIN books ON books.owner_id = users.id
    GROUP BY users.id
    ORDER BY users.created_at
  `).all();

  const invitationToken = req.session.invitationToken;
  req.session.invitationToken = undefined;

  res.render('admin', { users, invitationToken });
});

router.post('/invitations', (req, res) => {
  req.session.invitationToken = createInvitation('user', req.user.id);
  res.redirect('/admin');
});

router.post('/users/:id/toggle', (req, res) => {
  if (req.params.id !== req.user.id) {
    db.prepare('UPDATE users SET is_active = 1 - is_active WHERE id = ?').run(req.params.id);
  }
  res.redirect('/admin');
});
