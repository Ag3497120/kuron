(function () {
  'use strict';

  if (typeof MyStore === 'undefined' || typeof MyUI === 'undefined') return;

  var state = {
    open: null,
    deleteArmed: false,
    deleteTimer: null
  };

  function $(id) { return document.getElementById(id); }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function render() {
    var keeps = MyUI.state.keeps;
    var order = MyUI.state.order;
    var list = MyStore.sortKeeps(keeps, order);

    var empty = $('empty');
    var sideHead = $('side-head');
    var cards = $('cards');
    if (!empty || !sideHead || !cards) return;

    var has = list.length > 0;
    empty.hidden = has;
    sideHead.hidden = !has;
    cards.hidden = !has;

    clearChildren(cards);

    for (var i = 0; i < list.length; i++) {
      (function (keep) {
        var card = document.createElement('div');
        card.className = 'card paper';

        var art = document.createElement('div');
        art.className = 'art';
        art.appendChild(MyUI.artFor(keep));
        card.appendChild(art);

        var row1 = document.createElement('div');
        row1.className = 'row1';
        var age = document.createElement('span');
        age.className = 'age';
        age.textContent = MyStore.displayAge(keep);
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = keep.label != null ? String(keep.label) : '';
        row1.appendChild(age);
        row1.appendChild(tag);
        card.appendChild(row1);

        var note = document.createElement('div');
        note.className = 'note';
        note.textContent = keep.note != null ? String(keep.note) : '';
        card.appendChild(note);

        var share = document.createElement('button');
        share.className = 'share';
        share.textContent = 'Share';
        share.addEventListener('click', function (e) {
          e.stopPropagation();
          MyUI.copyShareLink(keep);
        });
        card.appendChild(share);

        card.addEventListener('click', function () {
          openDetail(keep);
        });

        cards.appendChild(card);
      })(list[i]);
    }

    var newest = $('order-newest');
    var oldest = $('order-oldest');
    if (newest) newest.classList.toggle('active', order === 'newest');
    if (oldest) oldest.classList.toggle('active', order === 'oldest');
  }

  function resetDeleteButton() {
    var btn = $('detail-delete');
    if (!btn) return;
    state.deleteArmed = false;
    if (state.deleteTimer) { clearTimeout(state.deleteTimer); state.deleteTimer = null; }
    btn.textContent = 'Delete this writing';
  }

  function openDetail(keep) {
    state.open = keep;
    var label = $('detail-label');
    var art = $('detail-art');
    var age = $('detail-age');
    var note = $('detail-note');
    var when = $('detail-when');
    if (label) label.textContent = keep.label != null ? String(keep.label) : '';
    if (art) {
      clearChildren(art);
      art.appendChild(MyUI.artFor(keep));
    }
    if (age) age.textContent = MyStore.displayAge(keep);
    if (note) note.textContent = keep.note != null ? String(keep.note) : '';
    if (when) when.textContent = 'Kept ' + MyStore.formatDate(keep.createdAt);
    resetDeleteButton();
    var detail = $('detail');
    if (detail) detail.hidden = false;
  }

  function closeDetail() {
    var detail = $('detail');
    if (detail) detail.hidden = true;
    state.open = null;
    resetDeleteButton();
  }

  function clearHash() {
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {
      location.hash = '';
    }
  }

  function route() {
    var hash = location.hash || '';
    var shared = $('shared');
    var header = document.querySelector('header.top');
    var tabs = $('tabs');
    var main = $('main');
    var detail = $('detail');

    if (hash.indexOf('#s=') === 0) {
      var k = MyStore.readShareFromHash(hash);
      if (k) {
        if (header) header.hidden = true;
        if (tabs) tabs.hidden = true;
        if (main) main.hidden = true;
        if (detail) detail.hidden = true;
        if (shared) shared.hidden = false;
        var art = $('shared-art');
        if (art) {
          clearChildren(art);
          art.appendChild(MyUI.artFor(k));
        }
        var age = $('shared-age');
        if (age) age.textContent = MyStore.displayAge(k);
        var label = $('shared-label');
        if (label) label.textContent = k.label != null ? String(k.label) : '';
        var note = $('shared-note');
        if (note) note.textContent = k.note != null ? String(k.note) : '';
        return;
      } else {
        clearHash();
        MyUI.toast("This link couldn't be opened");
      }
    }

    if (header) header.hidden = false;
    if (tabs) tabs.hidden = false;
    if (main) main.hidden = false;
    if (shared) shared.hidden = true;
  }

  function bind() {
    var newest = $('order-newest');
    var oldest = $('order-oldest');
    if (newest) newest.addEventListener('click', function () {
      MyUI.state.order = 'newest';
      MyUI.changed();
    });
    if (oldest) oldest.addEventListener('click', function () {
      MyUI.state.order = 'oldest';
      MyUI.changed();
    });

    var closeBtn = $('detail-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { closeDetail(); });

    var detail = $('detail');
    if (detail) detail.addEventListener('click', function (e) {
      if (e.target === detail) closeDetail();
    });

    var copyBtn = $('detail-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (state.open) MyUI.copyShareLink(state.open);
    });

    var saveBtn = $('detail-save');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      if (state.open) MyUI.saveImage(state.open);
    });

    var deleteBtn = $('detail-delete');
    if (deleteBtn) deleteBtn.addEventListener('click', function () {
      if (!state.open) return;
      if (!state.deleteArmed) {
        state.deleteArmed = true;
        deleteBtn.textContent = 'Tap again to delete';
        if (state.deleteTimer) clearTimeout(state.deleteTimer);
        state.deleteTimer = setTimeout(function () {
          state.deleteArmed = false;
          deleteBtn.textContent = 'Delete this writing';
          state.deleteTimer = null;
        }, 4000);
        return;
      }
      var id = state.open.id;
      var keeps = MyUI.state.keeps;
      for (var i = 0; i < keeps.length; i++) {
        if (keeps[i] && keeps[i].id === id) { keeps.splice(i, 1); break; }
      }
      closeDetail();
      MyUI.changed();
      MyUI.toast('Deleted');
    });

    var sharedSave = $('shared-save');
    if (sharedSave) sharedSave.addEventListener('click', function () {
      var hash = location.hash || '';
      if (hash.indexOf('#s=') === 0) {
        var k = MyStore.readShareFromHash(hash);
        if (k) MyUI.saveImage(k);
      }
    });

    var sharedWrite = $('shared-write');
    if (sharedWrite) sharedWrite.addEventListener('click', function () {
      clearHash();
      var shared = $('shared');
      var header = document.querySelector('header.top');
      var tabs = $('tabs');
      var main = $('main');
      if (shared) shared.hidden = true;
      if (header) header.hidden = false;
      if (tabs) tabs.hidden = false;
      if (main) main.hidden = false;
      MyUI.showTab('write');
    });

    MyUI.onChange(render);

    document.addEventListener('ms:tab', function (e) {
      if (e && e.detail === 'side') render();
    });

    window.addEventListener('hashchange', route);
  }

  function init() {
    try { bind(); } catch (e) {}
    try { render(); } catch (e) {}
    try { route(); } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
