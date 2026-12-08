/* SWVP-AUTH — one login everywhere (Google only) — Firebase project swvp-721a0.
   Shared auth for the main site, the arcade, and ion.
   MASTER COPY: merge-work/pkg/swvp-auth.js (arcade package).
   Byte-identical copies: ion-pkg/swvp-auth.js; the main site inlines this file
   verbatim into oneblood-socialdark.html (the main-site deploy is a single
   inlined file with a fixed manifest — no slot for an extra file). Keep all
   copies in sync; the inline copy is generated from this file, never edited
   by hand.
   - Google provider ONLY. No email/password, no other providers.
   - Anonymous session first (wallets stay attached). Sign-in links the
     anonymous account to Google with linkWithPopup, so the Firebase uid —
     and the wallet under it — never changes.
   - If the Google account is already linked elsewhere
     (auth/credential-already-in-use), fall back to signInWithCredential and
     flag it (window.__swvpAuthLinkConflict + a note in the auth slot). The
     old anonymous wallet is NOT deleted; it stays under its guest uid.
   - Owner: candrickjames1122@gmail.com — SWVPAuth.isOwner().
   - One Firebase project (swvp-721a0) = one uid per Google account on every
     origin. Auth sessions are per-origin (browser storage), so the user taps
     sign-in once per site; the uid — and the wallet — is the same everywhere.
   - Safe when Firebase fails to load (offline): slots show "Sign-in offline"
     and pages fall back to their own anonymous flow. */
(function () {
  'use strict';
  if (window.SWVPAuth) return; // already loaded — never double-init
  var OWNER_EMAIL = 'candrickjames1122@gmail.com';
  var CONFIG = {
    apiKey: 'AIzaSyB1ERnGB2hAGclij5GN8H184U6jN_tVrKA',
    authDomain: 'swvp-721a0.firebaseapp.com',
    projectId: 'swvp-721a0',
    messagingSenderId: '1068856275039',
    appId: '1:1068856275039:web:77f79ebc6aefedb6252bea',
    measurementId: 'G-ECZN9Y71TT'
  };
  var auth = null, currentUser = null, authReady = false, booted = false;
  var readyWaiters = [], userListeners = [], note = '', styleDone = false;

  function getAuth() {
    if (typeof firebase === 'undefined' || !firebase.auth) return null;
    try {
      if (firebase.apps && !firebase.apps.length) firebase.initializeApp(CONFIG);
    } catch (e) { /* already initialized */ }
    try { return firebase.auth(); } catch (e) { return null; }
  }

  function injectStyle() {
    if (styleDone) return; styleDone = true;
    if (!document || !document.head) return;
    var st = document.createElement('style');
    st.setAttribute('data-swvp-auth-style', '1');
    st.textContent = [
      '[data-swvp-auth]{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.swvp-auth-btn{background:linear-gradient(90deg,#ff2a2a,#a86bff);color:#fff;border:0;border-radius:999px;padding:8px 14px;font:inherit;font-weight:800;font-size:12px;letter-spacing:1px;cursor:pointer;min-height:36px;white-space:nowrap}',
      '.swvp-auth-btn:active{transform:scale(.96)}',
      '.swvp-auth-out{background:#141414;border:1px solid rgba(168,107,255,.6);color:#efe6ff}',
      '.swvp-auth-name{color:#fff;font-weight:800;font-size:12px;letter-spacing:1px;white-space:nowrap}',
      '.swvp-auth-owner{color:#37d67a;font-weight:800;font-size:11px;letter-spacing:1px;white-space:nowrap}',
      '.swvp-auth-off{color:#8f8570;font-size:12px}',
      '.swvp-auth-note{color:#ffd94d;font-size:11px;line-height:1.3}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function shortName(u) {
    var n = (u && (u.displayName || u.email || '')) || '';
    n = String(n).trim();
    if (!n) return 'Player';
    return n.split(/\s+/)[0];
  }

  function renderSlot(slot) {
    while (slot.firstChild) slot.removeChild(slot.firstChild);
    if (!auth) {
      var off = document.createElement('span');
      off.className = 'swvp-auth-off';
      off.textContent = 'Sign-in offline';
      slot.appendChild(off);
      return;
    }
    if (!authReady) {
      var w = document.createElement('span');
      w.className = 'swvp-auth-off';
      w.textContent = '…';
      slot.appendChild(w);
      return;
    }
    if (currentUser && !currentUser.isAnonymous) {
      var nm = document.createElement('span');
      nm.className = 'swvp-auth-name';
      nm.textContent = shortName(currentUser);
      slot.appendChild(nm);
      if (isOwner()) {
        var ow = document.createElement('span');
        ow.className = 'swvp-auth-owner';
        ow.textContent = '● OWNER';
        ow.title = 'Owner — everything unlocked';
        slot.appendChild(ow);
      }
      var out = document.createElement('button');
      out.type = 'button';
      out.className = 'swvp-auth-btn swvp-auth-out';
      out.textContent = 'Sign out';
      out.addEventListener('click', function () { signOut().catch(function () {}); });
      slot.appendChild(out);
    } else {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swvp-auth-btn';
      btn.textContent = 'Sign in with Google';
      btn.addEventListener('click', function () { signInWithGoogle().catch(function () {}); });
      slot.appendChild(btn);
    }
    if (note) {
      var nt = document.createElement('span');
      nt.className = 'swvp-auth-note';
      nt.textContent = note;
      slot.appendChild(nt);
    }
  }

  function render() {
    if (!document || !document.querySelectorAll) return;
    var slots = document.querySelectorAll('[data-swvp-auth]');
    for (var i = 0; i < slots.length; i++) renderSlot(slots[i]);
  }

  function notify() {
    for (var i = 0; i < userListeners.length; i++) {
      try { userListeners[i](currentUser); } catch (e) {}
    }
  }

  function boot() {
    if (booted) return; booted = true;
    injectStyle();
    auth = getAuth();
    if (!auth) { authReady = true; render(); return; }
    auth.onAuthStateChanged(function (u) {
      currentUser = u;
      if (!authReady) {
        authReady = true;
        var w = readyWaiters; readyWaiters = [];
        for (var i = 0; i < w.length; i++) { try { w[i](null); } catch (e) {} }
      }
      notify(); render();
    });
  }

  function whenReady(fn) {
    boot();
    if (!auth) { fn(new Error('firebase unavailable')); return; }
    if (authReady) { fn(null); return; }
    readyWaiters.push(fn);
  }

  /* Resolve with {user} once a session exists (anonymous if needed).
     Pages that need a uid (Tavern wallet, main-site atom wallet) call this
     instead of firebase.auth().signInAnonymously(). */
  function readyUser() {
    return new Promise(function (resolve, reject) {
      if (!auth && !booted) boot();
      if (!auth) { reject(new Error('firebase unavailable')); return; }
      whenReady(function (err) {
        if (err) { reject(err); return; }
        if (auth.currentUser) { resolve({ user: auth.currentUser }); return; }
        auth.signInAnonymously().then(function (cred) { resolve(cred); }, reject);
      });
    });
  }

  function signInWithGoogle() {
    return new Promise(function (resolve, reject) {
      whenReady(function (err) {
        if (err || !auth) {
          note = 'Sign-in is unavailable right now (Firebase did not load).';
          render(); reject(err || new Error('firebase unavailable')); return;
        }
        var provider;
        try {
          provider = new firebase.auth.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
        } catch (e) { reject(e); return; }
        var u = auth.currentUser;
        var op;
        if (u && u.isAnonymous) {
          var prevUid = u.uid;
          op = u.linkWithPopup(provider).catch(function (linkErr) {
            if (linkErr && linkErr.code === 'auth/credential-already-in-use' && linkErr.credential) {
              try { localStorage.setItem('swvp_prev_anon_uid', prevUid); } catch (e) {}
              window.__swvpAuthLinkConflict = { prevUid: prevUid, email: (linkErr.email || '') };
              note = 'That Google account was already linked elsewhere — signed in fresh. Your guest wallet is still saved under your guest ID.';
              return auth.signInWithCredential(linkErr.credential);
            }
            throw linkErr;
          });
        } else if (u) {
          op = Promise.resolve({ user: u }); // already signed in with Google
        } else {
          op = auth.signInWithPopup(provider);
        }
        op.then(function (cred) {
          /* Keep a link-conflict note visible: the success handler must not
             wipe the warning that the wallet switched to a fresh Google uid. */
          if (!window.__swvpAuthLinkConflict) note = '';
          render(); resolve(cred);
        }, function (e) {
          if (e && e.code === 'auth/popup-closed-by-user') { note = 'Sign-in cancelled — nothing changed.'; }
          else if (e && e.code === 'auth/popup-blocked') { note = 'The sign-in popup was blocked — allow popups for this site and try again.'; }
          else if (e && e.code === 'auth/operation-not-allowed') { note = 'Google sign-in is not switched on yet — guest play and your wallet still work.'; }
          else if (e) { note = 'Sign-in failed (' + (e.code || 'unknown') + '). Nothing changed.'; }
          render(); reject(e);
        });
      });
    });
  }

  function signOut() {
    if (!auth) return Promise.resolve();
    return auth.signOut().then(function () {
      note = '';
      /* Back to a guest session so wallets/chat keep working. The Google
         wallet stays under the Google uid until the next sign-in. Note: pages
         that captured the old uid (e.g. the Tavern's myUid) pick the guest
         session up on reload. */
      return auth.signInAnonymously().catch(function () {});
    });
  }

  function isOwner() {
    return !!(currentUser && currentUser.email &&
      String(currentUser.email).toLowerCase() === OWNER_EMAIL);
  }

  function getUser() { return currentUser; }

  function onUser(fn) {
    if (typeof fn !== 'function') return;
    userListeners.push(fn);
    if (currentUser) { try { fn(currentUser); } catch (e) {} }
  }

  window.SWVPAuth = {
    init: boot,
    readyUser: readyUser,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    isOwner: isOwner,
    getUser: getUser,
    onUser: onUser,
    OWNER_EMAIL: OWNER_EMAIL
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { boot(); render(); });
  } else { boot(); render(); }
})();
