"""Accounts and login sessions."""
import hashlib
import hmac
import re
import secrets
import threading
import time

from psycopg2 import errors

from db import connect

SESSION_SECONDS = 7 * 24 * 60 * 60
EMAIL = re.compile(r'[^@\s]+@[^@\s]+\.[^@\s]+')
N, R, P = 2 ** 14, 8, 1
MAX_FAILURES, WINDOW_SECONDS = 10, 300
FAILURES = {}
TAKEN = 'Is email se account pehle se bana hua hai. Log in karein.'
LOCK = threading.Lock()


class AuthError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=N, r=R, p=P)
    return f'{salt.hex()}${digest.hex()}'


def password_matches(password, stored):
    salt = bytes.fromhex(stored.split('$')[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


# Checked when the email is unknown, so both failures take about the same time.
DUMMY_HASH = hash_password(secrets.token_hex(16))


def _credentials(email, password):
    if not isinstance(email, str) or not isinstance(password, str):
        raise AuthError('Email aur password dono zaroori hain.')
    email = email.strip().lower()
    if len(email) > 254 or not EMAIL.fullmatch(email):
        raise AuthError('Sahi email address likhein.')
    return email, password


def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _start_session(cursor, user_id):
    token = secrets.token_urlsafe(32)
    cursor.execute('DELETE FROM sessions WHERE expires_at < now()')
    cursor.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) "
        "VALUES (%s, %s, now() + %s * interval '1 second')",
        (_token_hash(token), user_id, SESSION_SECONDS))
    return token


def _check_new_password(password):
    if not (8 <= len(password) <= 128 and re.search(r'[a-z]', password)
            and re.search(r'[A-Z]', password) and re.search(r'[0-9]', password)):
        raise AuthError('Password kam se kam 8 characters ka ho, jis mein capital letter, small letter aur number ho.')


def signup(email, password):
    """Create an account and log it in. Returns (user, session token)."""
    email, password = _credentials(email, password)
    _check_new_password(password)
    password_hash = hash_password(password)
    try:
        with connect() as cursor:
            cursor.execute(
                'INSERT INTO users (email, password_hash) VALUES (%s, %s) RETURNING id, email, plan',
                (email, password_hash))
            user = dict(cursor.fetchone())
            token = _start_session(cursor, user.pop('id'))
    except errors.UniqueViolation:
        raise AuthError(TAKEN, 409) from None
    return user, token


def login(email, password):
    """Returns (user, session token)."""
    email, password = _credentials(email, password)
    with LOCK:
        now = time.monotonic()
        recent = [moment for moment in FAILURES.get(email, []) if now - moment < WINDOW_SECONDS]
        if len(recent) >= MAX_FAILURES:
            raise AuthError('Bohat zyada ghalat koshishein. 5 minute baad try karein.', 429)
    with connect() as cursor:
        cursor.execute(
            'SELECT id, email, plan, password_hash FROM users WHERE lower(email) = %s', (email,))
        row = cursor.fetchone()
    matches = len(password) <= 128 and password_matches(password, row['password_hash'] if row else DUMMY_HASH)
    if not row or not matches:
        with LOCK:
            FAILURES[email] = recent + [now]
        raise AuthError('Email ya password ghalat hai.', 401)
    with LOCK:
        FAILURES.pop(email, None)
    with connect() as cursor:
        token = _start_session(cursor, row['id'])
    return {'email': row['email'], 'plan': row['plan']}, token


def user_for_token(token):
    if not token:
        return None
    with connect() as cursor:
        cursor.execute(
            'SELECT users.email, users.plan FROM sessions JOIN users ON users.id = sessions.user_id '
            'WHERE sessions.token_hash = %s AND sessions.expires_at > now()', (_token_hash(token),))
        row = cursor.fetchone()
    return dict(row) if row else None


def user_id_for_token(token):
    """The logged-in user's id, or an AuthError asking them to log in."""
    if token:
        with connect() as cursor:
            cursor.execute(
                'SELECT user_id FROM sessions WHERE token_hash = %s AND expires_at > now()', (_token_hash(token),))
            row = cursor.fetchone()
        if row:
            return row['user_id']
    raise AuthError('Pehle log in karein.', 401)


def logout(token):
    if token:
        with connect() as cursor:
            cursor.execute('DELETE FROM sessions WHERE token_hash = %s', (_token_hash(token),))
