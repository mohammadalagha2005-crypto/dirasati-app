const STORE = {
      SESSION: 'dirasati_v4_session',
      SAVED_LOGIN: 'dirasati_v4_saved_login',
      PREFS: 'dirasati_v4_prefs',
      COURSES: 'dirasati_v4_courses',
      FAV_COURSES: 'dirasati_v4_fav_courses',
      SORT_MODE: 'dirasati_v4_sort_mode',
      NOTES: 'dirasati_v4_notes',
      CARDS: 'dirasati_v4_cards',
      EXAMS: 'dirasati_v4_exams',
      INBOX: 'dirasati_v4_inbox',
      STUDY_MIN: 'dirasati_v4_study_min',
      LOG: 'dirasati_v4_conn_log',
      SYNC: 'dirasati_v4_last_sync',
      NOTIF_PREFS: 'dirasati_v4_notif_prefs',
      KNOWN_ITEMS: 'dirasati_v4_known_items',
      ALERTS: 'dirasati_v4_inapp_alerts',
      STUDY_COURSE: 'dirasati_v4_study_course',
      GPA: 'dirasati_v4_gpa',
      LOCAL_DONE: 'dirasati_v4_local_done',
      PLAN_DONE: 'dirasati_v4_plan_done'
    };

    let activeCourseId = null;
    let pomoTimer = null, pomoSeconds = 25 * 60, pomoRunning = false;
    const $ = id => document.getElementById(id);
    const getJSON = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
    const setJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { try { toast('المساحة ممتلئة: صدّر نسخة احتياطية'); } catch {} } };
    function dayKey(d = new Date()) { const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 10); }

    function normalizeUrl(raw) {
      let u = (raw || '').trim();
      if (!u) return '';
      if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
      return u.replace(/\/+$/, '');
    }

    function openExternalLink(url) {
      if (!url) return;
      try {
        const Browser = window.Capacitor?.Plugins?.Browser;
        if (Browser && typeof Browser.open === 'function') { Browser.open({ url }); return; }
      } catch {}
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
    }

    function toast(msg) {
      $('toast-text').textContent = msg; $('toast').classList.remove('hidden');
      clearTimeout(toast._t); toast._t = setTimeout(() => $('toast').classList.add('hidden'), 2600);
    }

    function addConnLog(message) {
      const logs = getJSON(STORE.LOG, []);
      logs.unshift({ time: new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }), message });
      setJSON(STORE.LOG, logs.slice(0, 5));
    }

    function updateNetUI() {
      const p = $('net-pill'); if (!p) return;
      p.style.background = navigator.onLine ? 'var(--success-soft)' : 'var(--warning-soft)';
      p.style.color = navigator.onLine ? 'var(--success)' : 'var(--warning)';
      p.textContent = navigator.onLine ? 'متصل' : 'بدون نت';
    }
    window.addEventListener('online', updateNetUI); window.addEventListener('offline', updateNetUI);

    function applyPrefs() {
      const p = getJSON(STORE.PREFS, { theme: 'dark', font: 'md' });
      document.documentElement.setAttribute('data-theme', p.theme || 'dark');
      document.documentElement.setAttribute('data-font', p.font || 'md');
    }
    $('quick-theme-btn').onclick = () => { const p = getJSON(STORE.PREFS, { theme: 'dark', font: 'md' }); const o = ['dark', 'amoled', 'light']; p.theme = o[(o.indexOf(p.theme || 'dark') + 1) % o.length]; setJSON(STORE.PREFS, p); applyPrefs(); };
    $('quick-font-btn').onclick = () => { const p = getJSON(STORE.PREFS, { theme: 'dark', font: 'md' }); const o = ['sm', 'md', 'lg']; p.font = o[(o.indexOf(p.font || 'md') + 1) % o.length]; setJSON(STORE.PREFS, p); applyPrefs(); };

    $('login-uni').onchange = e => { $('custom-url-box').classList.toggle('hidden', e.target.value !== 'custom'); };
    $('btn-open-any-moodle').onclick = () => { const u = normalizeUrl($('login-custom-url').value); if (u) openExternalLink(u); };

    function hydrateSavedLogin() {
      const saved = getJSON(STORE.SAVED_LOGIN, null);
      if (!saved) return;
      $('login-remember').checked = true;
      $('login-user').value = saved.user || '';
      $('login-pass').value = saved.pass || '';
      const opts = [...$('login-uni').options].map(o => o.value);
      if (opts.includes(saved.url)) {
        $('login-uni').value = saved.url;
        $('custom-url-box').classList.add('hidden');
      } else if (saved.url) {
        $('login-uni').value = 'custom';
        $('custom-url-box').classList.remove('hidden');
        $('login-custom-url').value = saved.url;
      }
    }

    function fetchTimeout(url, options, ms) {
      return Promise.race([
        fetch(url, options),
        new Promise((_, rej) => setTimeout(() => rej(new Error('انتهت مهلة الاتصال')), ms))
      ]);
    }

    async function smartFetch(url, timeoutMs = 12000, maxRetries = 2, options = {}) {
      let lastErr = null;
      for (let i = 1; i <= maxRetries; i++) {
        try { return await fetchTimeout(url, options, timeoutMs); }
        catch (e) { lastErr = e; if (i < maxRetries) await new Promise(r => setTimeout(r, 650 * i)); }
      }
      throw lastErr;
    }

    async function ensureNotifPermission() {
      try {
        if (window.Capacitor?.Plugins?.LocalNotifications) await window.Capacitor.Plugins.LocalNotifications.requestPermissions();
        else if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
      } catch {}
    }

    async function pushPhoneNotification(title, body, id = null, scheduleAt = null) {
      try {
        const LN = window.Capacitor?.Plugins?.LocalNotifications;
        if (LN) {
          const payload = { id: id || Math.floor(Math.random() * 100000), title, body };
          if (scheduleAt && scheduleAt.getTime() > Date.now()) payload.schedule = { at: scheduleAt };
          await LN.schedule({ notifications: [payload] });
          return;
        }
        if (!scheduleAt && 'Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
      } catch {}
    }

    function renderInAppAlerts() {
      const alerts = getJSON(STORE.ALERTS, []);
      const box = $('inapp-alerts-box');
      if (!box) return;
      if (!alerts.length) { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');
      $('inapp-alerts-list').innerHTML = alerts.slice(0, 6).map(a => `<div>• ${esc(a)}</div>`).join('');
    }
    window.dismissInAppAlerts = () => { setJSON(STORE.ALERTS, []); renderInAppAlerts(); };

    async function fetchInboxData(base) {
      const messages = [], notifs = [];
      try {
        const site = await (await smartFetch(`${base}&wsfunction=core_webservice_get_site_info`, 9000, 1)).json();
        if (site?.userid) {
          const conv = await (await smartFetch(`${base}&wsfunction=core_message_get_conversations&userid=${site.userid}&limitnum=15`, 9000, 1)).json();
          (conv?.conversations || []).forEach(c => {
            const last = c.messages?.[0];
            messages.push({
              id: c.id,
              sender: c.name || 'محادثة مودل',
              text: (last?.text || '').replace(/<[^>]+>/g, ' ').trim() || 'رسالة جديدة',
              time: last?.timecreated ? new Date(last.timecreated * 1000).toLocaleString('ar-EG') : ''
            });
          });
        }
      } catch {}
      try {
        const nRes = await (await smartFetch(`${base}&wsfunction=message_popup_get_popup_notifications&limit=15`, 9000, 1)).json();
        (nRes?.notifications || []).forEach(n => {
          notifs.push({
            id: n.id,
            title: n.subject || 'إشعار مودل',
            text: (n.text || n.fullmessage || '').replace(/<[^>]+>/g, ' ').trim(),
            time: n.timecreated ? new Date(n.timecreated * 1000).toLocaleString('ar-EG') : ''
          });
        });
      } catch {}
      setJSON(STORE.INBOX, { messages, notifs });
      renderInbox();
    }

    function renderInbox() {
      const inbox = getJSON(STORE.INBOX, { messages: [], notifs: [] });
      $('moodle-messages-list').innerHTML = inbox.messages.length
        ? inbox.messages.map(m => `<div class="p-3 rounded-xl surface-2 space-y-1"><div class="flex justify-between font-extrabold"><span>${esc(m.sender)}</span><span class="text-[10px] text-muted">${esc(m.time)}</span></div><p class="text-muted">${esc(m.text)}</p><div class="flex gap-1.5 pt-1"><input id="rp-${esc(m.id)}" type="text" placeholder="اكتب رداً..." class="input-base flex-1 px-2.5 py-1.5 text-xs"><button type="button" onclick="sendReply('${esc(m.id)}')" class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-white" style="background:var(--primary);">إرسال</button></div></div>`).join('')
        : '<p class="text-muted">لا توجد رسائل متاحة من سيرفر الجامعة حالياً.</p>';
      $('moodle-notifs-list').innerHTML = inbox.notifs.length
        ? inbox.notifs.map(n => `<div class="p-3 rounded-xl surface-2 space-y-1"><div class="flex justify-between font-extrabold"><span>${esc(n.title)}</span><span class="text-[10px] text-muted">${esc(n.time)}</span></div><p class="text-muted">${esc(n.text)}</p></div>`).join('')
        : '<p class="text-muted">لا توجد إشعارات إضافية حالياً.</p>';
    }

    async function fetchRealMoodleData(silent = false) {
      const s = getJSON(STORE.SESSION, null);
      const banner = $('api-status-banner');
      if (!s || !s.token || !s.url) return;
      if (!navigator.onLine) { if (!silent) toast('أنت بدون نت'); return; }
      if (!silent) $('sync-spinner').classList.add('spinning');

      try {
        const base = `${s.url}/webservice/rest/server.php?wstoken=${encodeURIComponent(s.token)}&moodlewsrestformat=json`;
        const info = await (await smartFetch(`${base}&wsfunction=core_webservice_get_site_info`)).json();
        if (info?.exception) { if (/invalidtoken|accessexception/i.test(info.errorcode || '')) { if (await renewToken()) { return fetchRealMoodleData(silent); } localStorage.removeItem(STORE.SESSION); toast('انتهت الجلسة، سجّل الدخول من جديد'); setTimeout(() => location.reload(), 1500); return; } throw new Error(info.message || info.errorcode); }
        s.name = info.fullname || s.name; s.userid = info.userid; setJSON(STORE.SESSION, s);

        const coursesData = await (await smartFetch(`${base}&wsfunction=core_enrol_get_users_courses&userid=${info.userid}`)).json();
        const assignMap = {}, scheduledMap = {};

        try {
          const aRes = await (await smartFetch(`${base}&wsfunction=mod_assign_get_assignments`, 12000, 1)).json();
          for (const ac of (aRes?.courses || [])) {
            const list = [], sched = [];
            const stMap = {};
            await Promise.all((ac.assignments || []).filter(a => !((a.allowsubmissionsfromdate || 0) > Math.floor(Date.now() / 1000))).map(async a => { stMap[a.id] = await readSubmissionStatus(base, a.id); }));
            for (const a of (ac.assignments || [])) {
              const nowSec = Math.floor(Date.now() / 1000);
              const openSec = a.allowsubmissionsfromdate || 0;
              const dueSec = a.duedate || 0;
              if (openSec > nowSec) {
                sched.push({ id: 'a' + a.id, title: a.name || 'واجب مجدول', openAt: openSec * 1000, kind: 'واجب' });
                continue;
              }
              const sd = stMap[a.id] || await readSubmissionStatus(base, a.id);
              const hrs = dueSec > 0 ? Math.round((dueSec * 1000 - Date.now()) / 3600000) : null;
              const cfg = {};
              (a.configs || []).forEach(x => { cfg[`${x.subtype}_${x.plugin}_${x.name}`] = x.value; });
              const atts = (a.introattachments || []).filter(f => f.fileurl).map(f => ({ name: f.filename || 'ملف', url: f.fileurl + (f.fileurl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(s.token) }));
              list.push({
                id: String(a.id),
                kind: 'واجب',
                title: a.name || 'واجب',
                desc: (a.intro || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
                submitted: sd.submitted, draft: sd.draft, graded: sd.graded, gradeText: sd.gradeText,
                subFiles: sd.subFiles, subText: sd.subText, feedbackText: sd.feedbackText, canEdit: sd.canEdit,
                dueHours: hrs,
                dueDate: dueSec > 0 ? new Date(dueSec * 1000).toISOString() : null,
                status: sd.submitted ? 'تم الإنجاز' : (sd.draft ? 'مسودة (لم تُسلَّم بعد)' : (dueSec > 0 ? (hrs < 0 ? 'انتهى الموعد' : (hrs >= 24 ? `متبقي ${Math.ceil(hrs / 24)} يوم` : `متبقي ${hrs} ساعة`)) : 'مطلوب')),
                canFile: cfg['assignsubmission_file_enabled'] === '1',
                canText: cfg['assignsubmission_onlinetext_enabled'] === '1',
                maxFiles: Number(cfg['assignsubmission_file_maxfilesubmissions'] || 1),
                maxBytes: Number(cfg['assignsubmission_file_maxsubmissionsizebytes'] || 0),
                fileTypes: cfg['assignsubmission_file_filetypeslist'] || '',
                needsSubmit: Number(a.submissiondrafts) === 1,
                noSubmit: Number(a.nosubmissions) === 1,
                attachments: atts,
                url: `${s.url}/mod/assign/view.php?id=${a.cmid || ''}`
              });
            }
            assignMap[String(ac.id)] = list;
            scheduledMap[String(ac.id)] = sched;
          }
        } catch {}

        if (Array.isArray(coursesData)) {
          const newsByCourse = {};
          try {
            const qs = coursesData.map((c, i) => `&courseids[${i}]=${c.id}`).join('');
            const fr = await (await smartFetch(`${base}&wsfunction=mod_forum_get_forums_by_courses${qs}`, 12000, 1)).json();
            if (Array.isArray(fr)) fr.filter(f => f.type === 'news').forEach(f => { newsByCourse[String(f.course)] = f.id; });
          } catch {}
          const mapped = await Promise.all(coursesData.map(async c => {
            const files = [], tasks = [...(assignMap[String(c.id)] || [])], scheduled = [...(scheduledMap[String(c.id)] || [])];
            let gradeStr = '--', gradeItems = [];
            try {
              const secs = await (await smartFetch(`${base}&wsfunction=core_course_get_contents&courseid=${c.id}`, 10000, 1)).json();
              const nowSec = Math.floor(Date.now() / 1000);
              (secs || []).forEach((sec, sIdx) => (sec.modules || []).forEach((mod, mIdx) => {
                const ts = (mod.dates?.[0]?.timestamp || (nowSec - (sIdx * 86400 + mIdx * 3600))) * 1000;
                const availFrom = mod.dates?.find(d => d.dataid === 'timeopen')?.timestamp;
                if (availFrom && availFrom > nowSec) {
                  scheduled.push({ id: 'm' + mod.id, title: mod.name || 'محتوى مجدول', openAt: availFrom * 1000, kind: mod.modname });
                  return;
                }
                if (mod.modname === 'quiz') {
                  const done = mod.completiondata?.state === 1 || mod.completiondata?.state === 2;
                  tasks.push({
                    id: 'q' + mod.id, kind: 'كويز', title: mod.name || 'كويز',
                    desc: '', submitted: done, graded: done, gradeText: done ? 'مكتمل' : 'غير مقيّم',
                    status: done ? 'تم الإنجاز' : 'متاح', url: mod.url || `${s.url}/mod/quiz/view.php?id=${mod.id}`, ts
                  });
                  return;
                }
                if (mod.modname === 'url') {
                  const rawUrl = mod.contents?.[0]?.fileurl || mod.url;
                  if (rawUrl) files.push({ name: mod.name || 'رابط', section: sec.name || '', type: 'link', url: rawUrl, ts });
                  return;
                }
                if ((mod.modname === 'label' || mod.modname === 'page') && mod.description) {
                  files.push({ name: mod.name || 'إعلان', section: sec.name || '', type: 'announcement', text: mod.description.replace(/<[^>]+>/g, ' ').trim(), ts });
                  return;
                }
                (mod.contents || []).forEach(f => {
                  if (f.fileurl) {
                    const sep = f.fileurl.includes('?') ? '&' : '?';
                    const fname = f.filename || mod.name || 'ملف';
                    files.push({ name: fname, section: sec.name || '', type: 'file', isPdf: /\.pdf$/i.test(fname), sizeMB: f.filesize ? (f.filesize / 1048576).toFixed(2) : '0.1', url: `${f.fileurl}${sep}token=${encodeURIComponent(s.token)}`, ts });
                  }
                });
              }));
            } catch {}

            try {
              const gr = await (await smartFetch(`${base}&wsfunction=gradereport_user_get_grade_items&courseid=${c.id}&userid=${info.userid}`, 9000, 1)).json();
              const tot = gr?.usergrades?.[0]?.gradeitems?.find(x => x.itemtype === 'course');
              if (tot?.gradeformatted && tot.gradeformatted !== '-') gradeStr = tot.gradeformatted.replace(/<[^>]+>/g, '');
              gradeItems = (gr?.usergrades?.[0]?.gradeitems || []).filter(x => x.itemtype !== 'course').map(x => ({ name: x.itemname || x.itemmodule || 'عنصر', grade: stripHtml(x.gradeformatted || '-'), pct: stripHtml(x.percentageformatted || '') }));
            } catch {}

            const announcements = [];
            if (newsByCourse[String(c.id)]) {
              for (const fn of ['mod_forum_get_forum_discussions', 'mod_forum_get_forum_discussions_paginated']) {
                try {
                  const dr = await (await smartFetch(`${base}&wsfunction=${fn}&forumid=${newsByCourse[String(c.id)]}&perpage=10`, 9000, 1)).json();
                  if (dr?.exception) continue;
                  (dr?.discussions || []).forEach(d => announcements.push({ id: String(d.discussion || d.id), title: d.name || d.subject || 'إعلان', text: stripHtml(d.message || ''), author: d.userfullname || '', ts: (d.timemodified || d.created || 0) * 1000 }));
                  break;
                } catch {}
              }
            }
            return { id: String(c.id), code: c.shortname || `C-${c.id}`, name: c.fullname || 'مساق', grade: gradeStr, url: `${s.url}/course/view.php?id=${c.id}`, files, tasks, scheduled, announcements, gradeItems };
          }));

          const ldone = new Set(getJSON(STORE.LOCAL_DONE, []));
          mapped.forEach(c => c.tasks.forEach(t => { if (ldone.has(`${c.id}:${t.id}`)) { t.submitted = true; t.status = 'تم الإنجاز'; } }));
          const prev = new Set(getJSON(STORE.KNOWN_ITEMS, []));
          const keys = [], alerts = [];
          mapped.forEach(c => {
            c.files.forEach(f => { const k = `f:${c.id}:${f.name}`; keys.push(k); if (prev.size && !prev.has(k)) alerts.push(`جديد في ${c.code}: ${f.name}`); });
            c.tasks.forEach(t => { const k = `t:${c.id}:${t.id}`; keys.push(k); if (prev.size && !prev.has(k)) alerts.push(`${t.kind} جديد في ${c.code}: ${t.title}`); });
          });
          mapped.forEach(c => (c.announcements || []).forEach(an => { const k = `n:${c.id}:${an.id}`; keys.push(k); if (prev.size && !prev.has(k) && an.ts > Date.now() - 3 * 86400000) alerts.push(`إعلان جديد في ${c.code}: ${an.title}`); }));
          setJSON(STORE.KNOWN_ITEMS, keys);
          if (alerts.length) {
            setJSON(STORE.ALERTS, [...alerts, ...getJSON(STORE.ALERTS, [])].slice(0, 10)); logNotifs(alerts);
            if (getNotifPrefs().newItems) pushPhoneNotification(alerts.length > 1 ? `${alerts.length} عناصر جديدة في مودل` : 'جديد في مودل', alerts.slice(0, 3).join(' • '));
          }

          setJSON(STORE.COURSES, mapped);
          scheduleDueReminders(mapped);
          setJSON(STORE.SYNC, new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }));
          addConnLog(`مزامنة ${mapped.length} مساق بنجاح.`);
          banner.classList.add('hidden');
          await fetchInboxData(base);
          if (!silent) toast('تمت المزامنة ✓');
        }
      } catch (err) {
        banner.classList.remove('hidden'); banner.textContent = 'تنبيه: ' + err.message;
        addConnLog('خطأ مزامنة: ' + err.message);
      } finally {
        $('sync-spinner').classList.remove('spinning');
        renderDashboard(); renderCourses();
      }
    }

    $('btn-test-conn').onclick = async () => {
      const url = normalizeUrl($('login-uni').value === 'custom' ? $('login-custom-url').value : $('login-uni').value);
      const box = $('conn-test-status');
      box.classList.remove('hidden'); box.style.background = 'var(--primary-soft)'; box.style.color = 'var(--primary)'; box.textContent = 'جاري الفحص...';
      try { await smartFetch(`${url}/login/token.php`, 8000, 1); box.style.background = 'var(--success-soft)'; box.style.color = 'var(--success)'; box.textContent = 'السيرفر متاح ✓'; }
      catch { box.style.background = 'var(--danger-soft)'; box.style.color = 'var(--danger)'; box.textContent = 'تعذر الاتصال مباشرة من المتصفح.'; }
    };

    $('btn-live-login').onclick = async () => {
      const url = normalizeUrl($('login-uni').value === 'custom' ? $('login-custom-url').value : $('login-uni').value);
      const user = $('login-user').value.trim(), pass = $('login-pass').value;
      if (!url || !user || !pass) return;
      $('login-open-official').href = url;
      $('btn-live-login').disabled = true; $('btn-live-login').textContent = 'جاري الدخول...';
      try {
        const res = await smartFetch(`${url}/login/token.php`, 10000, 2, {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&service=moodle_mobile_app`
        });
        const data = await res.json();
        if (data?.token) {
          if ($('login-remember').checked) { setJSON(STORE.SAVED_LOGIN, { url, user }); try { localStorage.setItem('dirasati_v5_cred', btoa(unescape(encodeURIComponent(pass)))); } catch {} } else localStorage.removeItem('dirasati_v5_cred');if (false) setJSON(STORE.SAVED_LOGIN, { url, user });
          else localStorage.removeItem(STORE.SAVED_LOGIN);
          setJSON(STORE.SESSION, { name: user, uni: $('login-uni').selectedOptions[0].text, url, token: data.token });
          enterApp();
        } else { $('login-err').classList.remove('hidden'); $('login-err-msg').textContent = data?.error || 'بيانات خاطئة'; }
      } catch { $('login-err').classList.remove('hidden'); $('login-err-msg').textContent = 'تعذر الاتصال بالسيرفر'; }
      finally { $('btn-live-login').disabled = false; $('btn-live-login').textContent = 'ابدأ الآن'; }
    };

    function switchTab(tab, sub) {
      ['dashboard', 'courses', 'inbox', 'tools', 'settings'].forEach(t => $('tab-' + t).classList.toggle('hidden', t !== tab));
      document.querySelectorAll('.bnav-btn').forEach(b => b.style.color = b.dataset.tab === tab ? 'var(--primary)' : 'var(--text-muted)');
      if (tab === 'tools' && sub) switchTool(sub);
      if (tab === 'settings') $('conn-log-list').innerHTML = getJSON(STORE.LOG, []).slice(0, 5).map(l => `<div class="p-2 rounded-lg surface-2"><b>${l.time}:</b> ${l.message}</div>`).join('') || '<p class="text-muted">لا يوجد سجل بعد.</p>';
      if (tab === 'inbox') renderInbox();
    }
    document.querySelectorAll('.bnav-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

    function fmtCountdown(ms) {
      const d = ms - Date.now();
      if (d <= 0) return 'مفتوح الآن';
      const days = Math.floor(d / 86400000), hrs = Math.floor((d % 86400000) / 3600000), mins = Math.floor((d % 3600000) / 60000);
      return days > 0 ? `${days}ي ${hrs}س` : `${hrs}س ${mins}د`;
    }

    function renderDashboard() {
      const s = getJSON(STORE.SESSION, {});
      $('dash-student-name').textContent = s.name || 'طالب';
      $('dash-student-uni').textContent = s.uni || s.url || '';
      if (s.url) $('dash-open-moodle').href = s.url;
      $('top-sync-time').textContent = `آخر تحديث: ${getJSON(STORE.SYNC, 'الآن')}`;
      renderInAppAlerts();

      const courses = getJSON(STORE.COURSES, []);
      $('dash-courses-count').textContent = String(courses.length);

      const sched = [];
      courses.forEach(c => (c.scheduled || []).forEach(x => sched.push({ ...x, courseCode: c.code })));
      $('scheduled-section').classList.toggle('hidden', !sched.length);
      $('scheduled-count').textContent = `${sched.length} عنصر`;
      $('dash-scheduled-list').innerHTML = sched.sort((a,b) => a.openAt - b.openAt).slice(0, 5).map(x => `
        <div class="card p-3 flex items-center justify-between gap-2">
          <div class="min-w-0"><p class="text-xs font-extrabold truncate">${esc(x.title)}</p><p class="text-[10px] text-muted">${esc(x.courseCode)} • يفتح: ${new Date(x.openAt).toLocaleString('ar-EG')}</p></div>
          <span class="shrink-0 px-2.5 py-1 rounded-full text-[10px] font-extrabold" style="background:var(--warning-soft); color:var(--warning);">${fmtCountdown(x.openAt)}</span>
        </div>`).join('');

      const tasks = [];
      courses.forEach(c => (c.tasks || []).filter(t => !t.submitted).forEach(t => tasks.push({ ...t, courseName: c.name, courseId: c.id })));
      tasks.sort((a, b) => Number(a.submitted) - Number(b.submitted) || (a.dueHours ?? 9999) - (b.dueHours ?? 9999));
      const shown = tasks;
      $('tasks-count-pill').textContent = `${shown.length} عنصر`;
      $('dash-tasks-list').innerHTML = shown.length
        ? shown.slice(0, 8).map(t => `
          <div onclick="switchTab('courses');openCourse('${t.courseId}');switchCourseSub('tasks');" class="cursor-pointer card p-3.5 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0"><p class="text-sm font-extrabold truncate">${esc(t.title)}</p><p class="text-[11px] text-muted truncate">${esc(t.courseName)} • ${esc(t.kind || 'واجب')}</p></div>
              <span class="shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold" style="background:${t.submitted ? 'var(--success-soft)' : (t.dueHours != null && t.dueHours < 0 ? 'var(--danger-soft)' : 'var(--primary-soft)')}; color:${t.submitted ? 'var(--success)' : (t.dueHours != null && t.dueHours < 0 ? 'var(--danger)' : 'var(--primary)')};">${esc(t.status)}</span>
            </div>
            <div class="flex items-center justify-between text-[10px] text-muted">
              <span>${esc(t.gradeText || 'غير مقيّم')}</span>
              ${t.url ? `<button type="button" onclick="event.stopPropagation();openExternalLink('${jsUrl(t.url)}')" class="font-extrabold" style="color:var(--primary);">فتح ↗</button>` : ''}
            </div>
          </div>`).join('')
        : '<div class="card p-4 text-center text-xs text-muted">أنجزت كل شيء. استمتع بوقتك 🎉</div>';

      renderExams();
    }

    function renderCourses() {
      const q = ($('course-search')?.value || '').trim().toLowerCase();
      const favs = new Set(getJSON(STORE.FAV_COURSES, []));
      let courses = getJSON(STORE.COURSES, []);
      if (q) courses = courses.filter(c => (c.name + c.code + (c.files||[]).map(f=>f.name).join(' ')).toLowerCase().includes(q));
      courses.sort((a,b) => Number(favs.has(b.id)) - Number(favs.has(a.id)));
      $('courses-badge').textContent = `${courses.length} مساق`;
      $('courses-grid').innerHTML = courses.map(c => `
        <div class="card p-4 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div onclick="openCourse('${c.id}')" class="cursor-pointer min-w-0 flex-1">
              <span class="text-[10px] font-extrabold" style="color:var(--primary);">${esc(c.code)}</span>
              <h3 class="text-base font-black truncate">${esc(c.name)}</h3>
              <p class="text-xs text-muted">${(c.files||[]).length} عنصر • ${(c.tasks||[]).length} واجب/كويز</p>
            </div>
            <button type="button" onclick="toggleFavCourse('${c.id}')" class="px-2.5 py-1 rounded-xl text-xs font-bold surface-2">${favs.has(c.id) ? '★' : '☆'}</button>
          </div>
        </div>`).join('');
    }
    window.toggleFavCourse = id => {
      const set = new Set(getJSON(STORE.FAV_COURSES, []));
      set.has(id) ? set.delete(id) : set.add(id);
      setJSON(STORE.FAV_COURSES, [...set]);
      renderCourses();
    };
    $('course-search').oninput = renderCourses;

    function applySortToFiles(files, mode) {
      const arr = [...(files || [])];
      if (mode === 'newest') return arr.sort((a,b) => (b.ts || 0) - (a.ts || 0));
      if (mode === 'oldest') return arr.sort((a,b) => (a.ts || 0) - (b.ts || 0));
      return arr;
    }

    window.openCourse = cid => {
      activeCourseId = cid;
      const c = getJSON(STORE.COURSES, []).find(x => x.id === cid); if (!c) return;
      $('courses-list-wrap').classList.add('hidden'); $('course-detail-wrap').classList.remove('hidden');
      $('cd-code').textContent = c.code; $('cd-name').textContent = c.name; $('cd-grade').textContent = c.grade || '--';
      const sortMap = getJSON(STORE.SORT_MODE, {});
      const mode = sortMap[cid] || 'moodle';
      document.querySelectorAll('.sort-btn').forEach(b => {
        b.style.background = b.dataset.sort === mode ? 'var(--primary)' : 'transparent';
        b.style.color = b.dataset.sort === mode ? '#fff' : 'var(--text-muted)';
        b.onclick = () => { const m = getJSON(STORE.SORT_MODE, {}); m[cid] = b.dataset.sort; setJSON(STORE.SORT_MODE, m); openCourse(cid); };
      });

      const files = applySortToFiles(c.files, mode);
      $('csub-files').innerHTML = files.length ? files.map(f => {
        if (f.type === 'announcement') return `<div class="card p-3.5 space-y-1" style="border-right:3px solid var(--primary);"><p class="text-xs font-extrabold">${esc(f.name)}</p><p class="text-[11px] text-muted">${esc(f.text || '')}</p></div>`;
        const vb = f.isPdf ? `<button type="button" onclick="viewPdf('${jsUrl(f.url)}','${esc(f.name)}')" class="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold surface-2" style="color:var(--primary);">عرض</button>` : '';
        const btnLabel = f.type === 'link' ? 'فتح تلقائي ↗' : 'فتح ↗';
        return `<div class="card p-3.5 flex items-center justify-between gap-2"><div class="min-w-0"><p class="text-xs font-bold truncate">${esc(f.name)}</p><p class="text-[10px] text-muted">${esc(f.section || '')}</p></div><button type="button" onclick="openExternalLink('${jsUrl(f.url)}')" class="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-white" style="background:${f.type==='link'?'var(--success)':'var(--primary)'};">${btnLabel}</button>${vb}</div>`;
      }).join('') : '<div class="card p-4 text-center text-xs text-muted">لا يوجد محتوى هنا بعد.</div>';

      renderCourseTasks(c); renderCourseNews(c); renderCourseGrades(c);

      $('cd-note-area').value = getJSON(STORE.NOTES, {})[cid] || '';
      renderCards(cid);
      switchCourseSub('files');
    };

    $('btn-back-courses').onclick = () => { $('course-detail-wrap').classList.add('hidden'); $('courses-list-wrap').classList.remove('hidden'); };
    function switchCourseSub(sub) {
      ['files','tasks','news','grades','notes','cards','forums'].forEach(s => $('csub-'+s).classList.toggle('hidden', s !== sub));
      if (sub === 'forums') loadForums();
      document.querySelectorAll('.csub-btn').forEach(b => { b.style.background = b.dataset.csub === sub ? 'var(--surface)' : 'transparent'; b.style.color = b.dataset.csub === sub ? 'var(--text)' : 'var(--text-muted)'; });
    }
    window.switchCourseSub = switchCourseSub;
    document.querySelectorAll('.csub-btn').forEach(b => b.onclick = () => switchCourseSub(b.dataset.csub));
    $('cd-note-area').oninput = e => { const n = getJSON(STORE.NOTES, {}); n[activeCourseId] = e.target.value; setJSON(STORE.NOTES, n); };

    $('btn-gen-cards').onclick = () => {
      const txt = ($('cd-note-area').value || '').trim();
      if (!txt) { toast('اكتب ملاحظات أولاً'); return; }
      const lines = txt.split(/\n+/).map(x => x.trim()).filter(Boolean).slice(0, 8);
      const cards = getJSON(STORE.CARDS, {});
      cards[activeCourseId] = lines.map((line, i) => ({ q: `نقطة مراجعة #${i+1}`, a: line }));
      setJSON(STORE.CARDS, cards);
      renderCards(activeCourseId);
      switchCourseSub('cards');
      toast('تم توليد البطاقات ✓');
    };
    function renderCards(cid) {
      const list = (getJSON(STORE.CARDS, {})[cid]) || [];
      $('csub-cards').innerHTML = list.length ? list.map(item => `
        <details class="card p-3.5"><summary class="text-xs font-extrabold cursor-pointer">${esc(item.q)}</summary><p class="text-xs text-muted mt-2">${esc(item.a)}</p></details>`).join('') : '<div class="card p-4 text-center text-xs text-muted">اضغط «توليد بطاقات مراجعة» من تبويب ملاحظاتي.</div>';
    }

    // الامتحانات
    function populateExamCourses() {
      const courses = getJSON(STORE.COURSES, []);
      const opts = courses.length ? courses.map(c => `<option value="${esc(c.code)} - ${esc(c.name)}">${esc(c.code)} - ${esc(c.name)}</option>`).join('') : '<option value="مساق عام">مساق عام</option>';
      $('exam-course-in').innerHTML = opts;
      $('pomo-course').innerHTML = opts;
    }

    function renderExams() {
      const ex = getJSON(STORE.EXAMS, []).sort((a,b) => new Date(a.date) - new Date(b.date));
      $('dash-exams-grid').innerHTML = ex.length ? ex.slice(0, 4).map(e => `
        <div class="card p-3 space-y-1">
          <p class="text-xs font-extrabold truncate">${esc(e.course || '')} • ${esc(e.type || 'امتحان')}</p>
          <p class="text-sm font-black" style="color:var(--primary);">${fmtCountdown(new Date(e.date).getTime())}</p>
          <p class="text-[10px] text-muted truncate">${esc(e.mode || '')} ${e.room ? '• ' + esc(e.room) : ''}</p>
        </div>`).join('') : '<div class="card p-3 col-span-2 text-center text-xs text-muted">لا توجد امتحانات مجدولة.</div>';

      $('exams-manage-list').innerHTML = ex.map(e => `
        <div class="card p-3.5 space-y-1.5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="text-xs font-black">${esc(e.course || '')} — ${esc(e.type || '')}</p>
              <p class="text-[11px] text-muted">${new Date(e.date).toLocaleString('ar-EG')} • ${esc(e.mode || '')} ${e.room ? '• قاعة: ' + esc(e.room) : ''}</p>
            </div>
            <div class="flex gap-1 shrink-0">
              <button type="button" onclick="editExam('${e.id}')" class="px-2 py-1 rounded-lg surface-2 text-[10px] font-bold">تعديل</button>
              <button type="button" onclick="deleteExam('${e.id}')" class="px-2 py-1 rounded-lg text-[10px] font-bold text-white" style="background:var(--danger);">حذف</button>
            </div>
          </div>
          ${e.notes ? `<p class="text-[11px] text-muted">الداخل: ${esc(e.notes)}</p>` : ''}
        </div>`).join('');
    }

    $('exam-add-btn').onclick = () => {
      const course = $('exam-course-in').value, type = $('exam-type-in').value, mode = $('exam-mode-in').value;
      const date = $('exam-date-in').value, room = $('exam-room-in').value.trim(), notes = $('exam-notes-in').value.trim();
      const remindHours = Number($('exam-remind-in').value) || 24;
      if (!date) { toast('اختر تاريخ الامتحان'); return; }
      const ex = getJSON(STORE.EXAMS, []);
      const editId = $('exam-id-in').value;
      const item = { id: editId || ('ex' + Date.now()), course, type, mode, date: new Date(date).toISOString(), room, notes, remindHours };
      const next = editId ? ex.map(x => x.id === editId ? item : x) : [...ex, item];
      setJSON(STORE.EXAMS, next);
      const remindAt = new Date(new Date(date).getTime() - remindHours * 3600000);
      pushPhoneNotification(`تذكير امتحان ${type}`, `${course} (${mode})`, hashId('ex:' + item.id), remindAt);
      $('exam-id-in').value = ''; $('exam-cancel-btn').classList.add('hidden');
      renderExams(); renderDashboard(); toast('تم حفظ الامتحان وجدولة التنبيه ✓');
    };
    window.editExam = id => {
      const e = getJSON(STORE.EXAMS, []).find(x => x.id === id); if (!e) return;
      $('exam-id-in').value = e.id; $('exam-course-in').value = e.course || ''; $('exam-type-in').value = e.type || 'ميد (Midterm)';
      $('exam-mode-in').value = e.mode || 'وجاهي'; $('exam-room-in').value = e.room || ''; $('exam-notes-in').value = e.notes || '';
      $('exam-remind-in').value = String(e.remindHours || 24);
      const dt = new Date(e.date); dt.setMinutes(dt.getMinutes() - dt.getTimezoneOffset());
      $('exam-date-in').value = dt.toISOString().slice(0, 16);
      $('exam-cancel-btn').classList.remove('hidden');
    };
    window.deleteExam = id => { setJSON(STORE.EXAMS, getJSON(STORE.EXAMS, []).filter(x => x.id !== id)); renderExams(); renderDashboard(); };
    $('exam-cancel-btn').onclick = () => { $('exam-id-in').value = ''; $('exam-cancel-btn').classList.add('hidden'); };

    // ضغط الصور والملفات + دمج PDF
    function switchTool(tool) {
      if (tool === 'cal') renderCalendar();
      if (tool === 'plan') renderPlan();
      ['compress','exams','study','calc','cal','plan'].forEach(t => $('tool-'+t).classList.toggle('hidden', t !== tool));
      document.querySelectorAll('.tool-pill').forEach(b => {
        b.style.background = b.dataset.tool === tool ? 'var(--primary)' : 'var(--surface-2)';
        b.style.color = b.dataset.tool === tool ? '#fff' : 'var(--text)';
      });
    }
    document.querySelectorAll('.tool-pill').forEach(b => b.onclick = () => switchTool(b.dataset.tool));
    $('comp-quality').oninput = () => $('comp-quality-val').textContent = $('comp-quality').value + '%';

    let compressedImages = [];
    $('comp-file-input').onchange = async e => {
      const files = [...(e.target.files || [])]; if (!files.length) return;
      compressedImages = [];
      let totalBefore = 0, totalAfter = 0;
      $('comp-preview-list').innerHTML = '';
      const q = Number($('comp-quality').value) / 100;

      for (const f of files) {
        totalBefore += f.size;
        if (f.type.startsWith('image/')) {
          const dres = await new Promise(res => {
            const r = new FileReader(); r.onload = ev => {
              const img = new Image(); img.onload = () => {
                const c = document.createElement('canvas');
                const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
                c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
                const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
                res({ url: c.toDataURL('image/jpeg', q), w: c.width, h: c.height });
              }; img.onerror = () => res(null); img.src = ev.target.result;
            }; r.readAsDataURL(f);
          });
          if (!dres) { toast('تعذرت قراءة: ' + f.name); totalBefore -= f.size; continue; }
          const dataUrl = dres.url; const approxBytes = Math.round((dataUrl.length - 23) * 0.75);
          totalAfter += approxBytes;
          compressedImages.push({ name: f.name.replace(/\.[^.]+$/, '.jpg'), dataUrl, w: dres.w, h: dres.h, blob: dataUrlToBlob(dataUrl) });
          $('comp-preview-list').innerHTML += `<img src="${dataUrl}" class="w-full h-28 object-cover rounded-xl surface-2">`;
        } else {
          const blob = new Blob([await f.arrayBuffer()], { type: f.type || 'application/octet-stream' });
          totalAfter += blob.size;
          compressedImages.push({ name: f.name, blob });
          $('comp-preview-list').innerHTML += `<div class="p-3 rounded-xl surface-2 text-[11px] font-bold truncate">${esc(f.name)} <span class="text-muted">(بدون ضغط)</span></div>`;
        }
      }
      $('comp-before').textContent = (totalBefore / 1024).toFixed(0) + ' KB';
      $('comp-after').textContent = (totalAfter / 1024).toFixed(0) + ' KB';
      $('comp-result-box').classList.remove('hidden'); e.target.value = '';
    };

    $('comp-pdf-btn').onclick = async () => {
      const imgs = compressedImages.filter(x => x.dataUrl);
      if (!imgs.length) { toast('اختر صوراً أولاً'); return; }
      const pages = imgs.map(i => ({ w: i.w, h: i.h, bytes: Uint8Array.from(atob(i.dataUrl.split(',')[1]), c => c.charCodeAt(0)) }));
      await saveFiles([{ name: 'dirasati-' + dayKey() + '.pdf', blob: buildPdf(pages) }]);
    };
    $('comp-download').onclick = ev => { ev.preventDefault(); if (compressedImages.length) saveFiles(compressedImages); };

    $('btn-share-summary').onclick = async () => {
      const courses = getJSON(STORE.COURSES, []);
      const pending = [];
      courses.forEach(c => (c.tasks||[]).filter(t=>!t.submitted).forEach(t => pending.push(`- ${c.code}: ${t.title} (${t.status})`)));
      const text = `ملخص دراستي:\n${pending.length ? pending.join('\n') : 'لا توجد واجبات معلقة.'}`;
      try { await navigator.clipboard.writeText(text); toast('تم نسخ ملخص اليوم ✓'); } catch { toast('تعذر النسخ'); }
    };

    window.scrollToNearestTask = () => $('urgent-tasks-section').scrollIntoView({ behavior: 'smooth' });
    $('btn-sync').onclick = () => fetchRealMoodleData(false);
    $('btn-refresh-inbox').onclick = () => {
      const s = getJSON(STORE.SESSION, null);
      if (s?.token && s?.url) fetchInboxData(`${s.url}/webservice/rest/server.php?wstoken=${encodeURIComponent(s.token)}&moodlewsrestformat=json`);
    };
    $('btn-logout-wipe').onclick = () => {
      const keepData = confirm('الاحتفاظ بملاحظاتك وبطاقاتك وامتحانات وحاسبتك على هذا الجهاز؟\nموافق = احتفاظ، إلغاء = مسح كل شيء');
      const keep = {};
      ['SAVED_LOGIN', 'PREFS', ...(keepData ? BACKUP_KEYS : [])].forEach(k => { const v = localStorage.getItem(STORE[k]); if (v != null) keep[STORE[k]] = v; });
      localStorage.clear();
      Object.entries(keep).forEach(([k, v]) => localStorage.setItem(k, v));
      location.reload();
    };

    // ===== أدوات مساعدة =====
    function esc(v) { return String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
    function jsUrl(u) { return String(u || '').replace(/'/g, '%27').replace(/"/g, '%22').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\\/g, '%5C'); }

    // ===== إعدادات الإشعارات + تذكير الواجبات =====
    function getNotifPrefs() { return { newItems: true, due: true, hours: 24, ...getJSON(STORE.NOTIF_PREFS, {}) }; }
    function hydrateNotifPrefs() {
      const p = getNotifPrefs();
      $('pref-notif-new').checked = !!p.newItems;
      $('pref-notif-due').checked = !!p.due;
      $('pref-notif-hours').value = String(p.hours);
    }
    function hashId(str) { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return (Math.abs(h) % 2000000000) + 1; }
    function scheduleDueReminders(courses) {
      const p = getNotifPrefs();
      if (!p.due) return;
      (courses || []).forEach(c => (c.tasks || []).forEach(t => {
        if (t.submitted || !t.dueDate) return;
        const at = new Date(new Date(t.dueDate).getTime() - p.hours * 3600000);
        if (isNaN(at.getTime()) || at.getTime() <= Date.now()) return;
        pushPhoneNotification(`تذكير: ${t.title}`, `${c.code} • اقترب موعد التسليم`, hashId('due:' + c.id + ':' + t.id), at);
      }));
    }
    function saveNotifPrefs() {
      setJSON(STORE.NOTIF_PREFS, { newItems: $('pref-notif-new').checked, due: $('pref-notif-due').checked, hours: Number($('pref-notif-hours').value) || 24 });
      scheduleDueReminders(getJSON(STORE.COURSES, []));
      toast('تم حفظ إعدادات الإشعارات ✓');
    }
    ['pref-notif-new', 'pref-notif-due', 'pref-notif-hours'].forEach(id => { $(id).onchange = saveNotifPrefs; });

    // ===== أدوات التسليم وقراءة حالة الواجب =====
    function stripHtml(h) { return String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
    function safeFileName(u) { try { return decodeURIComponent(String(u || '').split('?')[0].split('/').pop() || 'ملف'); } catch { return 'ملف'; } }
    function fmtBytes(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }

    async function moodleCall(s, fn, params = {}) {
      const body = new URLSearchParams({ wstoken: s.token, wsfunction: fn, moodlewsrestformat: 'json', ...params });
      const res = await fetchTimeout(`${s.url}/webservice/rest/server.php`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString()
      }, 30000);
      const data = await res.json();
      if (data && data.exception) throw new Error(data.message || data.errorcode || 'خطأ من السيرفر');
      return data;
    }

    async function readSubmissionStatus(base, assignId) {
      const out = { ok: false, submitted: false, draft: false, graded: false, gradeText: 'غير مقيّم', subFiles: [], subText: '', feedbackText: '', canEdit: true };
      try {
        const st = await (await smartFetch(`${base}&wsfunction=mod_assign_get_submission_status&assignid=${assignId}`, 8000, 1)).json();
        if (st?.exception) return out;
        out.ok = true;
        const sub = st?.lastattempt?.submission;
        if (sub?.status === 'submitted') out.submitted = true;
        if (sub?.status === 'draft') out.draft = true;
        out.canEdit = st?.lastattempt?.canedit !== false;
        (sub?.plugins || []).forEach(pl => {
          if (pl.type === 'file') (pl.fileareas || []).forEach(fa => (fa.files || []).forEach(f => out.subFiles.push(safeFileName(f.fileurl || f.filepath))));
          if (pl.type === 'onlinetext') out.subText = stripHtml(pl.editorfields?.[0]?.text || '');
        });
        const fb = st?.feedback;
        if (fb?.grade?.grade && fb.grade.grade !== '-') {
          out.graded = true;
          out.gradeText = `مقيّم: ${fb.gradefordisplay ? stripHtml(fb.gradefordisplay) : fb.grade.grade}`;
        }
        (fb?.plugins || []).forEach(pl => { if (pl.type === 'comments') out.feedbackText = stripHtml(pl.editorfields?.[0]?.text || ''); });
      } catch {}
      return out;
    }

    function cancelDueReminder(cid, tid) {
      try { const LN = window.Capacitor?.Plugins?.LocalNotifications; if (LN) LN.cancel({ notifications: [{ id: hashId('due:' + cid + ':' + tid) }] }); } catch {}
    }

    async function uploadDraftFiles(s, files, onProgress) {
      let itemid = 0;
      for (let i = 0; i < files.length; i++) {
        onProgress(i + 1, files.length);
        const fd = new FormData();
        fd.append('token', s.token); fd.append('filearea', 'draft'); fd.append('itemid', String(itemid));
        fd.append('file_1', files[i], files[i].name);
        const res = await fetchTimeout(`${s.url}/webservice/upload.php`, { method: 'POST', body: fd }, 180000);
        const data = await res.json();
        if (data && (data.error || data.exception)) throw new Error(data.error || data.message || 'فشل رفع الملف');
        if (!Array.isArray(data) || !data[0]) throw new Error('رد غير متوقع من السيرفر أثناء رفع الملف');
        itemid = data[0].itemid;
      }
      return itemid;
    }

    // ===== عرض واجبات المساق =====
    function taskCardHtml(c, t) {
      const done = !!t.submitted;
      const bg = done ? 'var(--success-soft)' : (t.draft ? 'var(--warning-soft)' : 'var(--primary-soft)');
      const cl = done ? 'var(--success)' : (t.draft ? 'var(--warning)' : 'var(--primary)');
      const canSubmit = t.kind === 'واجب' && !t.noSubmit && (t.canFile || t.canText) && (!done || t.canEdit);
      const mdBtn = (t.kind === 'كويز' || t.noSubmit) ? `<button type="button" onclick="markDone('${esc(c.id)}','${esc(t.id)}')" class="w-full py-2 rounded-xl surface-2 text-xs font-extrabold" style="color:var(--success);">${done ? '↩︎ إلغاء الإنجاز' : '✓ تم الإنجاز'}</button>` : '';
      const label = done ? 'تعديل التسليم' : (t.draft ? 'إكمال التسليم' : 'تسليم من التطبيق');
      const atts = (t.attachments || []).map(f => `<button type="button" onclick="openExternalLink('${jsUrl(f.url)}')" class="px-2.5 py-1 rounded-lg surface-2 text-[10px] font-bold">📄 ${esc(f.name)}</button>`).join('');
      return `
        <div class="card p-3.5 space-y-2" ${done ? 'style="border-right:3px solid var(--success);"' : ''}>
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0"><p class="text-xs font-extrabold">${esc(t.title)}</p><p class="text-[10px] text-muted">${esc(t.kind || 'واجب')} • ${esc(t.gradeText || 'غير مقيّم')}</p></div>
            <span class="shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold" style="background:${bg}; color:${cl};">${done ? '✓ ' : ''}${esc(t.status)}</span>
          </div>
          ${t.desc ? `<p class="text-[11px] text-muted">${esc(t.desc)}</p>` : ''}
          ${atts ? `<div class="flex flex-wrap gap-1.5">${atts}</div>` : ''}
          ${mdBtn}
          ${(t.subFiles || []).length ? `<p class="text-[10px] text-muted">📎 المُسلَّم: ${esc(t.subFiles.join('، '))}</p>` : ''}
          ${t.subText ? `<p class="text-[10px] text-muted line-clamp-2">📝 ${esc(t.subText)}</p>` : ''}
          ${t.feedbackText ? `<div class="rounded-xl p-2.5 text-[11px]" style="background:var(--success-soft);">💬 ملاحظات المدرّس: ${esc(t.feedbackText)}</div>` : ''}
          <div class="grid ${canSubmit ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
            ${canSubmit ? `<button type="button" onclick="openSubmit('${esc(c.id)}','${esc(t.id)}')" class="py-2 rounded-xl text-white text-xs font-extrabold" style="background:var(--primary);">${label}</button>` : ''}
            <button type="button" onclick="openExternalLink('${jsUrl(t.url)}')" class="py-2 rounded-xl surface-2 text-xs font-extrabold" style="color:var(--primary);">فتح في مودل ↗</button>
          </div>
        </div>`;
    }
    function renderCourseTasks(c) {
      const list = [...(c.tasks || [])].sort((a, b) => Number(a.submitted) - Number(b.submitted));
      $('csub-tasks').innerHTML = list.length ? list.map(t => taskCardHtml(c, t)).join('') : '<div class="card p-4 text-center text-xs text-muted">لا توجد واجبات أو كويزات.</div>';
    }
    function renderCourseNews(c) {
      const list = c.announcements || [];
      $('csub-news').innerHTML = list.length ? list.map(a => `
        <div class="card p-3.5 space-y-1" style="border-right:3px solid var(--primary);">
          <p class="text-xs font-extrabold">${esc(a.title)}</p>
          <p class="text-[10px] text-muted">${esc(a.author)}${a.ts ? ' • ' + esc(new Date(a.ts).toLocaleString('ar-EG')) : ''}</p>
          <p class="text-[11px] text-muted" style="white-space:pre-wrap;">${esc(a.text)}</p>
        </div>`).join('') : '<div class="card p-4 text-center text-xs text-muted">لا توجد إعلانات حالياً. اضغط «مزامنة» للتحديث.</div>';
    }
    function renderCourseGrades(c) {
      const list = c.gradeItems || [];
      const total = c.grade && c.grade !== '--' ? `<div class="card p-3.5 flex items-center justify-between"><span class="text-xs font-extrabold">المجموع الكلي</span><span class="text-sm font-black" style="color:var(--primary);">${esc(c.grade)}</span></div>` : '';
      $('csub-grades').innerHTML = total + (list.length
        ? list.map(g => `<div class="card p-3 flex items-center justify-between gap-2"><span class="text-xs font-bold truncate">${esc(g.name)}</span><span class="shrink-0 text-xs font-extrabold">${esc(g.grade)}${g.pct ? ' <span class="text-muted">(' + esc(g.pct) + ')</span>' : ''}</span></div>`).join('')
        : '<div class="card p-4 text-center text-xs text-muted">لا توجد درجات منشورة بعد.</div>');
    }

    // ===== نافذة التسليم =====
    let smCtx = null, smFiles = [];
    function smTask() {
      if (!smCtx) return null;
      const c = getJSON(STORE.COURSES, []).find(x => x.id === smCtx.cid);
      return c ? (c.tasks || []).find(x => x.id === smCtx.tid) : null;
    }
    function smError(msg) { const e = $('sm-error'); e.textContent = msg || ''; e.classList.toggle('hidden', !msg); }
    function renderSmFiles() {
      $('sm-file-list').innerHTML = smFiles.map((f, i) => `<div class="flex items-center justify-between gap-2 p-2 rounded-lg surface-2"><span class="truncate">${esc(f.name)} <span class="text-muted">(${fmtBytes(f.size)})</span></span><button type="button" data-rm="${i}" class="sm-rm font-black" style="color:var(--danger);">✕</button></div>`).join('');
      document.querySelectorAll('.sm-rm').forEach(b => b.onclick = () => { smFiles.splice(Number(b.dataset.rm), 1); renderSmFiles(); });
    }
    window.openSubmit = (cid, tid) => {
      const c = getJSON(STORE.COURSES, []).find(x => x.id === cid);
      const t = c && (c.tasks || []).find(x => x.id === tid);
      if (!t) return;
      smCtx = { cid, tid }; smFiles = []; smError('');
      $('sm-course').textContent = c.code; $('sm-title').textContent = t.title;
      $('sm-text-box').classList.toggle('hidden', !t.canText);
      $('sm-file-box').classList.toggle('hidden', !t.canFile);
      $('sm-text').value = t.subText || '';
      const info = [];
      if (t.dueDate) info.push('الموعد النهائي: ' + new Date(t.dueDate).toLocaleString('ar-EG'));
      if (t.canFile) info.push(`حتى ${t.maxFiles} ملف` + (t.maxBytes > 0 ? ` (الواحد حتى ${fmtBytes(t.maxBytes)})` : ''));
      if (t.canFile && t.fileTypes) info.push('الأنواع المسموحة: ' + t.fileTypes);
      if ((t.subFiles || []).length) info.push('ملفاتك الحالية: ' + t.subFiles.join('، ') + ' (تُستبدل إذا اخترت ملفات جديدة)');
      info.push(t.needsSubmit ? 'بعد الحفظ يُرسل التسليم نهائياً للمدرّس.' : 'يُعتمد التسليم مباشرة بعد الإرسال.');
      $('sm-info').textContent = info.join(' • ');
      const toks = String(t.fileTypes || '').split(/[;,\s]+/).filter(Boolean);
      $('sm-files').accept = toks.length && toks.every(x => x.startsWith('.')) ? toks.join(',') : '';
      $('sm-files').value = '';
      renderSmFiles();
      $('sm-progress').classList.add('hidden'); $('sm-send').disabled = false; $('sm-send').textContent = 'تسليم';
      $('submit-modal').classList.remove('hidden');
    };
    $('sm-close').onclick = () => $('submit-modal').classList.add('hidden');
    $('sm-files').onchange = e => {
      const t = smTask(); if (!t) return;
      for (const f of [...(e.target.files || [])]) {
        if (smFiles.length >= (t.maxFiles || 1)) { smError(`الحد الأقصى ${t.maxFiles || 1} ملف`); break; }
        if (t.maxBytes > 0 && f.size > t.maxBytes) { smError(`الملف ${f.name} أكبر من الحد المسموح (${fmtBytes(t.maxBytes)})`); continue; }
        smError(''); smFiles.push(f);
      }
      e.target.value = ''; renderSmFiles();
    };
    $('sm-send').onclick = async () => {
      const t = smTask(); const s = getJSON(STORE.SESSION, null);
      if (!t || !s || !s.token) return;
      const text = $('sm-text').value.trim();
      if (!text && !smFiles.length && !(t.subFiles || []).length) { smError('أضف نصاً أو ملفاً قبل التسليم'); return; }
      if (!navigator.onLine) { smError('أنت بدون إنترنت'); return; }
      smError(''); const btn = $('sm-send'); btn.disabled = true;
      const prog = $('sm-progress'); prog.classList.remove('hidden'); prog.textContent = 'جاري التجهيز...';
      try {
        const params = { assignmentid: t.id };
        let draftId = 0;
        if (t.canFile && smFiles.length) {
          draftId = await uploadDraftFiles(s, smFiles, (i, n) => { prog.textContent = `جاري رفع الملف ${i} من ${n}...`; });
          params['plugindata[files_filemanager]'] = String(draftId);
        }
        if (t.canText && (text || t.subText)) {
          let eid = 0;
          try { const r = await moodleCall(s, 'core_files_get_unused_draft_itemids', {}); eid = r && r.itemids && r.itemids[0] || 0; } catch {}
          if (!eid || eid === draftId) eid = Math.floor(Date.now() / 1000) + 7;
          params['plugindata[onlinetext_editor][text]'] = text;
          params['plugindata[onlinetext_editor][format]'] = '1';
          params['plugindata[onlinetext_editor][itemid]'] = String(eid);
        }
        prog.textContent = 'جاري حفظ التسليم...';
        const r1 = await moodleCall(s, 'mod_assign_save_submission', params);
        if (Array.isArray(r1) && r1.length) throw new Error(r1[0].message || 'رفض السيرفر حفظ التسليم');
        const base = `${s.url}/webservice/rest/server.php?wstoken=${encodeURIComponent(s.token)}&moodlewsrestformat=json`;
        prog.textContent = 'جاري التحقق من الحالة...';
        let sd = await readSubmissionStatus(base, t.id);
        if (!sd.submitted && (t.needsSubmit || sd.draft)) {
          prog.textContent = 'جاري إرسال التسليم نهائياً...';
          try {
            const r2 = await moodleCall(s, 'mod_assign_submit_for_grading', { assignmentid: t.id, acceptsubmissionstatement: '1' });
            if (Array.isArray(r2) && r2.length) throw new Error(r2[0].message || 'تعذر إرسال التسليم نهائياً');
          } catch (e2) { if (t.needsSubmit) throw e2; }
          sd = await readSubmissionStatus(base, t.id);
        }
        const courses = getJSON(STORE.COURSES, []);
        const cc = courses.find(x => x.id === smCtx.cid); const tt = cc && cc.tasks.find(x => x.id === t.id);
        if (tt) {
          if (sd.ok) { const { ok, ...rest } = sd; Object.assign(tt, rest); }
          else { tt.submitted = true; tt.draft = false; }
          tt.status = tt.submitted ? 'تم الإنجاز' : (tt.draft ? 'مسودة (لم تُسلَّم بعد)' : tt.status);
          setJSON(STORE.COURSES, courses);
          if (tt.submitted) cancelDueReminder(smCtx.cid, t.id);
        }
        $('submit-modal').classList.add('hidden');
        toast(tt && tt.submitted ? 'تم التسليم بنجاح ✓' : 'تم حفظ التسليم ✓');
        renderDashboard(); if (cc) renderCourseTasks(cc);
      } catch (e) {
        smError('تعذر التسليم: ' + (e.message || 'خطأ غير معروف')); prog.classList.add('hidden');
      } finally { btn.disabled = false; }
    };

    // ===== الرد على رسائلك =====
    window.sendReply = async id => {
      const inp = $('rp-' + id); const text = (inp && inp.value || '').trim(); if (!text) return;
      const s = getJSON(STORE.SESSION, null); if (!s || !s.token) return;
      try {
        await moodleCall(s, 'core_message_send_messages_to_conversation', { conversationid: id, 'messages[0][text]': text, 'messages[0][textformat]': '0' });
        toast('تم إرسال الرد ✓'); inp.value = '';
        fetchInboxData(`${s.url}/webservice/rest/server.php?wstoken=${encodeURIComponent(s.token)}&moodlewsrestformat=json`);
      } catch (e) { toast('تعذر الإرسال: ' + (e.message || '')); }
    };

    // ===== مؤقت التركيز =====
    let pomoIsBreak = false, pomoTotal = 25 * 60, pomoEnd = 0, pomoLogged = 0;
    const pad2 = n => String(n).padStart(2, '0');
    function pomoRender() { $('pomo-display').textContent = `${pad2(Math.floor(pomoSeconds / 60))}:${pad2(pomoSeconds % 60)}`; }
    function weekStudyMinutes() {
      const st = getJSON(STORE.STUDY_MIN, {}); let sum = 0;
      for (let i = 0; i < 7; i++) sum += st[dayKey(new Date(Date.now() - i * 86400000))] || 0;
      return sum;
    }
    function updatePomoLogged() {
      const today = getJSON(STORE.STUDY_MIN, {})[dayKey()] || 0;
      const cm = getJSON(STORE.STUDY_COURSE, {})[$('pomo-course').value] || 0;
      $('pomo-logged').textContent = `دقائق الدراسة المسجلة اليوم: ${today} دقيقة • هذا الأسبوع: ${weekStudyMinutes()} • هذا المساق: ${cm}`;
    }
    function pomoApplyMode() {
      const [m, k] = $('pomo-mode').value.split(':');
      clearInterval(pomoTimer); pomoRunning = false;
      pomoIsBreak = k === 'b'; pomoTotal = Number(m) * 60; pomoSeconds = pomoTotal; pomoLogged = 0;
      $('pomo-toggle').textContent = 'ابدأ'; pomoRender();
    }
    $('pomo-mode').onchange = pomoApplyMode;
    $('pomo-reset').onclick = pomoApplyMode;
    $('pomo-course').onchange = updatePomoLogged;
    $('pomo-toggle').onclick = () => {
      if (pomoRunning) { clearInterval(pomoTimer); pomoRunning = false; $('pomo-toggle').textContent = 'استكمال'; return; }
      pomoRunning = true; $('pomo-toggle').textContent = 'إيقاف'; pomoEnd = Date.now() + pomoSeconds * 1000;
      pomoTimer = setInterval(() => {
        pomoSeconds = Math.max(0, Math.round((pomoEnd - Date.now()) / 1000));
        pomoRender();
        const dn = Math.floor((pomoTotal - pomoSeconds) / 60) - pomoLogged;
        if (!pomoIsBreak && dn > 0) {
          pomoLogged += dn;
          const key = dayKey();
          const st = getJSON(STORE.STUDY_MIN, {}); st[key] = (st[key] || 0) + dn; setJSON(STORE.STUDY_MIN, st);
          const course = $('pomo-course').value || 'عام';
          const sc = getJSON(STORE.STUDY_COURSE, {}); sc[course] = (sc[course] || 0) + dn; setJSON(STORE.STUDY_COURSE, sc);
          updatePomoLogged();
        }
        if (pomoSeconds <= 0) {
          const wasBreak = pomoIsBreak;
          pomoApplyMode();
          toast(wasBreak ? 'انتهت الاستراحة، يلا نكمل 💪' : 'أحسنت! انتهت جلسة التركيز ✓');
          try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch {}
          pushPhoneNotification('مؤقت التركيز', wasBreak ? 'انتهت الاستراحة' : 'انتهت جلسة التركيز، خذ استراحة');
        }
      }, 1000);
    };

    // ===== حاسبات الدرجات =====
    let gpaRows = getJSON(STORE.GPA, null);
    if (!Array.isArray(gpaRows) || !gpaRows.length) gpaRows = [{ name: '', hours: 3, mark: '' }];
    function calcGpa() {
      let h = 0, w = 0;
      gpaRows.forEach(r => { const hrs = parseFloat(r.hours), m = parseFloat(r.mark); if (hrs > 0 && !isNaN(m)) { h += hrs; w += hrs * m; } });
      $('gpa-result').textContent = h ? (w / h).toFixed(2) + '%' : '--';
      $('gpa-hours').textContent = h ? `إجمالي الساعات المحسوبة: ${h}` : '';
    }
    function renderGpa() {
      $('gpa-rows').innerHTML = gpaRows.map((r, i) => `
        <div class="grid grid-cols-12 gap-1.5 items-center">
          <input data-i="${i}" data-f="name" value="${esc(r.name)}" placeholder="المادة" class="gpa-in input-base col-span-5 px-2 py-2 text-xs">
          <input data-i="${i}" data-f="hours" type="number" inputmode="decimal" value="${esc(r.hours)}" placeholder="ساعات" class="gpa-in input-base col-span-3 px-2 py-2 text-xs">
          <input data-i="${i}" data-f="mark" type="number" inputmode="decimal" value="${esc(r.mark)}" placeholder="العلامة" class="gpa-in input-base col-span-3 px-2 py-2 text-xs">
          <button type="button" data-del="${i}" class="gpa-del col-span-1 text-xs font-black" style="color:var(--danger);">✕</button>
        </div>`).join('');
      document.querySelectorAll('.gpa-in').forEach(inp => inp.oninput = () => {
        gpaRows[Number(inp.dataset.i)][inp.dataset.f] = inp.value; setJSON(STORE.GPA, gpaRows); calcGpa();
      });
      document.querySelectorAll('.gpa-del').forEach(b => b.onclick = () => {
        gpaRows.splice(Number(b.dataset.del), 1);
        if (!gpaRows.length) gpaRows.push({ name: '', hours: 3, mark: '' });
        setJSON(STORE.GPA, gpaRows); renderGpa();
      });
      calcGpa();
    }
    $('gpa-add').onclick = () => { gpaRows.push({ name: '', hours: 3, mark: '' }); setJSON(STORE.GPA, gpaRows); renderGpa(); };
    $('gpa-clear').onclick = () => { gpaRows = [{ name: '', hours: 3, mark: '' }]; setJSON(STORE.GPA, gpaRows); renderGpa(); };

    function calcFinal() {
      const fw = parseFloat($('fin-weight').value), cw = parseFloat($('fin-cw').value), tg = parseFloat($('fin-target').value);
      const out = $('fin-result');
      if (!(fw > 0 && fw <= 100)) { out.textContent = 'أدخل وزن الفاينل بين 1 و 100'; return; }
      $('fin-cw-max').textContent = String(100 - fw);
      if (isNaN(cw) || isNaN(tg)) { out.textContent = '--'; return; }
      const need = (tg - cw) / fw * 100;
      if (need > 100) out.textContent = `تحتاج ${need.toFixed(1)}% في الفاينل، وهذا فوق العلامة الكاملة`;
      else if (need <= 0) out.textContent = 'حققت هدفك بالفعل من أعمال الفصل 🎉';
      else out.textContent = `تحتاج ${need.toFixed(1)}% في الفاينل (${(need * fw / 100).toFixed(1)} من ${fw})`;
    }
    ['fin-weight', 'fin-cw', 'fin-target'].forEach(id => { $(id).oninput = calcFinal; });

    // ===== نسخة احتياطية =====
    const BACKUP_KEYS = ['NOTES', 'CARDS', 'EXAMS', 'FAV_COURSES', 'STUDY_MIN', 'STUDY_COURSE', 'GPA', 'LOCAL_DONE', 'PLAN_DONE'];
    $('btn-backup').onclick = () => {
      const data = {}; BACKUP_KEYS.forEach(k => { data[k] = getJSON(STORE[k], null); });
      const blob = new Blob([JSON.stringify({ app: 'dirasati', v: 4, data }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'dirasati-backup-' + dayKey() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('تم تصدير النسخة الاحتياطية ✓');
    };
    $('backup-file').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (!j || j.app !== 'dirasati' || !j.data) throw new Error('bad');
        BACKUP_KEYS.forEach(k => { if (j.data[k] != null) setJSON(STORE[k], j.data[k]); });
        toast('تم الاستيراد ✓'); setTimeout(() => location.reload(), 700);
      } catch { toast('ملف غير صالح'); }
      e.target.value = '';
    };


    // ===== إنجاز يدوي للكويزات =====
    window.markDone = (cid, tid) => {
      const ld = new Set(getJSON(STORE.LOCAL_DONE, [])), k = cid + ':' + tid;
      ld.has(k) ? ld.delete(k) : ld.add(k);
      setJSON(STORE.LOCAL_DONE, [...ld]);
      const courses = getJSON(STORE.COURSES, []);
      const c = courses.find(x => x.id === cid), t = c && c.tasks.find(x => x.id === tid);
      if (!t) return;
      t.submitted = ld.has(k); t.status = t.submitted ? 'تم الإنجاز' : 'متاح';
      setJSON(STORE.COURSES, courses);
      if (t.submitted) cancelDueReminder(cid, tid);
      renderCourseTasks(c); renderDashboard();
    };

    // ===== عارض PDF داخلي =====
    let viewerUrl = null;
    window.viewPdf = async (url, name) => {
      $('viewer-title').textContent = name; $('viewer-modal').classList.remove('hidden');
      try {
        const r = await fetchTimeout(url, {}, 60000);
        if (!r.ok) throw new Error('http');
        const b = await r.blob();
        if (viewerUrl) URL.revokeObjectURL(viewerUrl);
        viewerUrl = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
        $('viewer-frame').src = viewerUrl;
      } catch { $('viewer-modal').classList.add('hidden'); toast('تعذر العرض داخل التطبيق، سيُفتح خارجياً'); openExternalLink(url); }
    };
    $('viewer-close').onclick = () => { $('viewer-modal').classList.add('hidden'); $('viewer-frame').src = 'about:blank'; };

    // ===== التقويم الموحّد =====
    function renderCalendar() {
      const ev = [];
      getJSON(STORE.COURSES, []).forEach(c => {
        (c.tasks || []).forEach(t => { if (t.dueDate) ev.push({ at: new Date(t.dueDate).getTime(), title: t.title, sub: `${c.code} • ${t.kind || 'واجب'}`, done: !!t.submitted, color: 'var(--primary)' }); });
        (c.scheduled || []).forEach(x => ev.push({ at: x.openAt, title: x.title, sub: `${c.code} • يفتح`, done: false, color: 'var(--warning)' }));
      });
      getJSON(STORE.EXAMS, []).forEach(e => ev.push({ at: new Date(e.date).getTime(), title: `${e.type || 'امتحان'} — ${e.course || ''}`, sub: `${e.mode || ''} ${e.room ? '• ' + e.room : ''}`, done: false, color: 'var(--danger)' }));
      const list = ev.filter(e => !isNaN(e.at) && e.at >= Date.now() - 86400000).sort((a, b) => a.at - b.at);
      if (!list.length) { $('tool-cal').innerHTML = '<div class="card p-4 text-center text-xs text-muted">لا توجد مواعيد قادمة. اضغط «مزامنة» أولاً.</div>'; return; }
      let day = '', html = '';
      list.forEach(e => {
        const d = new Date(e.at).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
        if (d !== day) { day = d; html += `<h4 class="text-xs font-black pt-2">${esc(d)}</h4>`; }
        html += `<div class="card p-3 flex items-center justify-between gap-2" style="border-right:3px solid ${e.color};${e.done ? 'opacity:.55;' : ''}"><div class="min-w-0"><p class="text-xs font-extrabold truncate">${e.done ? '✓ ' : ''}${esc(e.title)}</p><p class="text-[10px] text-muted truncate">${esc(e.sub)}</p></div><span class="shrink-0 text-[10px] font-extrabold">${new Date(e.at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span></div>`;
      });
      $('tool-cal').innerHTML = html;
    }

    // ===== المنتديات =====
    const sess = () => getJSON(STORE.SESSION, null);
    async function loadForums() {
      const box = $('csub-forums'), s = sess(); if (!s) return;
      box.innerHTML = '<div class="card p-4 text-center text-xs text-muted">جاري التحميل...</div>';
      try {
        const frs = (await moodleCall(s, 'mod_forum_get_forums_by_courses', { 'courseids[0]': activeCourseId })).filter(f => f.type !== 'news');
        if (!frs.length) { box.innerHTML = '<div class="card p-4 text-center text-xs text-muted">لا توجد منتديات في هذا المساق.</div>'; return; }
        let html = '';
        for (const f of frs) {
          let ds = [];
          try { ds = (await moodleCall(s, 'mod_forum_get_forum_discussions', { forumid: f.id, perpage: 15 })).discussions || []; }
          catch { try { ds = (await moodleCall(s, 'mod_forum_get_forum_discussions_paginated', { forumid: f.id, perpage: 15 })).discussions || []; } catch {} }
          html += `<h4 class="text-xs font-black pt-1">${esc(f.name)}</h4>` + (ds.length ? ds.map(d => `<div onclick="openDiscussion('${esc(d.discussion || d.id)}')" class="card p-3 cursor-pointer"><p class="text-xs font-extrabold">${esc(d.name || d.subject)}</p><p class="text-[10px] text-muted">${esc(d.userfullname || '')} • ${d.numreplies || 0} رد</p></div>`).join('') : '<p class="text-[11px] text-muted">لا توجد مواضيع.</p>');
        }
        box.innerHTML = html;
      } catch (e) { box.innerHTML = `<div class="card p-4 text-center text-xs text-muted">تعذر تحميل المنتديات: ${esc(e.message)}</div>`; }
    }
    window.openDiscussion = async did => {
      const box = $('csub-forums'), s = sess();
      box.innerHTML = '<div class="card p-4 text-center text-xs text-muted">جاري التحميل...</div>';
      try {
        const r = await moodleCall(s, 'mod_forum_get_discussion_posts', { discussionid: did });
        const posts = r.posts || [];
        const first = posts[0];
        box.innerHTML = `<button type="button" onclick="loadForums()" class="text-xs font-extrabold" style="color:var(--primary);">→ العودة للمنتديات</button>` +
          posts.map(p => `<div class="card p-3 space-y-1"><p class="text-xs font-extrabold">${esc(p.subject || '')}</p><p class="text-[10px] text-muted">${esc((p.author && p.author.fullname) || p.userfullname || '')} • ${p.timecreated ? esc(new Date(p.timecreated * 1000).toLocaleString('ar-EG')) : ''}</p><p class="text-[11px]" style="white-space:pre-wrap;">${esc(stripHtml(p.message || ''))}</p></div>`).join('') +
          (first ? `<div class="card p-3 space-y-2"><textarea id="fr-text" rows="3" placeholder="اكتب رداً..." class="input-base w-full p-2.5 text-xs"></textarea><button type="button" onclick="sendForumReply('${esc(first.id)}','${esc(did)}')" class="w-full py-2 rounded-xl text-white text-xs font-extrabold" style="background:var(--primary);">إرسال الرد</button></div>` : '');
        box._subject = first ? first.subject : '';
      } catch (e) { box.innerHTML = `<div class="card p-4 text-xs text-muted">تعذر فتح الموضوع: ${esc(e.message)}</div>`; }
    };
    window.sendForumReply = async (pid, did) => {
      const t = ($('fr-text').value || '').trim(); if (!t) return;
      try {
        await moodleCall(sess(), 'mod_forum_add_discussion_post', { postid: pid, subject: 'Re: ' + ($('csub-forums')._subject || ''), message: t, messageformat: '0' });
        toast('تم إرسال الرد ✓'); openDiscussion(did);
      } catch (e) { toast('تعذر الإرسال: ' + (e.message || '')); }
    };

    // ===== رسالة جديدة =====
    function initNewMessage() {
      const anchor = $('moodle-messages-list'); if (!anchor || $('nm-box')) return;
      const el = document.createElement('div'); el.id = 'nm-box'; el.className = 'card p-4 space-y-2.5';
      el.innerHTML = `<h3 class="text-xs font-extrabold" style="color:var(--primary);">✍️ رسالة جديدة</h3>
        <div class="flex gap-1.5"><input id="nm-search" type="text" placeholder="ابحث باسم الشخص..." class="input-base flex-1 px-2.5 py-1.5 text-xs"><button id="nm-go" type="button" class="px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-white" style="background:var(--primary);">بحث</button></div>
        <div id="nm-results" class="space-y-1"></div>
        <div id="nm-compose" class="hidden space-y-1.5"><p id="nm-to" class="text-[11px] font-extrabold"></p><textarea id="nm-text" rows="3" class="input-base w-full p-2.5 text-xs"></textarea><button id="nm-send" type="button" class="w-full py-2 rounded-xl text-white text-xs font-extrabold" style="background:var(--success);">إرسال</button></div>`;
      anchor.parentElement.before(el);
      let target = null;
      $('nm-go').onclick = async () => {
        const q = $('nm-search').value.trim(), s = sess(); if (!q || !s) return;
        $('nm-results').innerHTML = '<p class="text-[11px] text-muted">جاري البحث...</p>';
        try {
          let users = [];
          try { const r = await moodleCall(s, 'core_message_message_search_users', { userid: s.userid, search: q, limitfrom: 0, limitnum: 10 }); users = [...(r.contacts || []), ...(r.noncontacts || [])]; }
          catch { users = await moodleCall(s, 'core_message_search_contacts', { searchtext: q }); }
          $('nm-results').innerHTML = users.length ? users.map(u => `<button type="button" data-uid="${esc(u.id)}" data-name="${esc(u.fullname)}" class="nm-pick w-full text-right p-2 rounded-lg surface-2 text-xs font-bold">${esc(u.fullname)}</button>`).join('') : '<p class="text-[11px] text-muted">لا نتائج.</p>';
          document.querySelectorAll('.nm-pick').forEach(b => b.onclick = () => { target = b.dataset.uid; $('nm-to').textContent = 'إلى: ' + b.dataset.name; $('nm-compose').classList.remove('hidden'); });
        } catch (e) { $('nm-results').innerHTML = `<p class="text-[11px] text-muted">تعذر البحث: ${esc(e.message)}</p>`; }
      };
      $('nm-send').onclick = async () => {
        const t = $('nm-text').value.trim(), s = sess(); if (!t || !target || !s) return;
        try { await moodleCall(s, 'core_message_send_instant_messages', { 'messages[0][touserid]': target, 'messages[0][text]': t, 'messages[0][textformat]': '0' }); toast('تم الإرسال ✓'); $('nm-text').value = ''; $('nm-compose').classList.add('hidden'); }
        catch (e) { toast('تعذر الإرسال: ' + (e.message || '')); }
      };
    }


    // ===== الخطة الأسبوعية الذكية =====
    let planItems = [], planKeys = [];
    function renderPlan() {
      const box = $('tool-plan'); planItems = []; planKeys = [];
      const t0 = new Date(); t0.setHours(0, 0, 0, 0);
      const days = [...Array(7)].map((_, i) => { const d = new Date(t0); d.setDate(d.getDate() + i); return { d, items: [], load: 0 }; });
      const idx = ts => Math.round((new Date(ts).setHours(0, 0, 0, 0) - t0.getTime()) / 86400000);
      const place = (it, from, to) => {
        from = Math.max(0, from); to = Math.min(6, Math.max(from, to));
        let b = days[from];
        for (let i = from; i <= to; i++) if (days[i].load < b.load) b = days[i];
        b.items.push(it); b.load += it.mins;
      };
      getJSON(STORE.COURSES, []).forEach(c => {
        const cv = `${c.code} - ${c.name}`;
        (c.tasks || []).forEach(t => {
          if (t.submitted || !t.dueDate) return;
          const di = idx(t.dueDate);
          if (di > 9) return;
          const mins = t.kind === 'كويز' ? 30 : 60;
          const late = di < 0;
          place({ icon: late ? '🔴' : '✍️', text: `${late ? 'متأخر: ' : 'اشتغل على '}${t.title}`, sub: c.code, mins, cv }, di - 3, di <= 0 ? 0 : di - 1);
          if (di >= 0 && di <= 6) days[di].items.push({ icon: '⏰', text: `موعد التسليم: ${t.title}`, sub: c.code, mins: 0 });
        });
      });
      getJSON(STORE.EXAMS, []).forEach(e => {
        const di = idx(e.date); if (di < 0 || di > 9) return;
        const cv = e.course || '', code = cv.split(' - ')[0];
        [3, 2, 1].forEach(k => { const d = di - k; if (d >= 0 && d <= 6) { days[d].items.push({ icon: '📚', text: `مراجعة ${e.type || 'امتحان'}${e.notes ? ': ' + e.notes.slice(0, 40) : ''}`, sub: code, mins: 50, cv }); days[d].load += 50; } });
        if (di <= 6) days[di].items.push({ icon: '📝', text: `${e.type || 'امتحان'} — ${code}`, sub: `${e.mode || ''} ${e.room || ''}`.trim(), mins: 0 });
      });
      if (!days.some(d => d.items.length)) { box.innerHTML = '<div class="card p-4 text-center text-xs text-muted">لا توجد واجبات أو امتحانات قريبة. اضغط «مزامنة» أو أضف امتحاناً.</div>'; return; }
      const pd = getJSON(STORE.PLAN_DONE, {});
      days.forEach(day => day.items.forEach(it => { it.key = dayKey(day.d) + '|' + it.text + '|' + it.sub; }));
      let tot = 0, dnm = 0; days.forEach(day => day.items.forEach(it => { if (it.mins) { tot += it.mins; if (pd[it.key]) dnm += it.mins; } }));
      const pct = tot ? Math.round(dnm / tot * 100) : 0;
      const head = `<div class="card p-3 space-y-1.5"><div class="flex justify-between text-[11px] font-extrabold"><span>تقدّم الأسبوع</span><span>${pct}% (${dnm} من ${tot} د)</span></div><div class="w-full h-2 rounded-full surface-2 overflow-hidden"><div style="width:${pct}%;height:100%;background:var(--success);"></div></div></div>`;
      box.innerHTML = head + days.map(day => {
        const name = day.d.getTime() === t0.getTime() ? 'اليوم' : day.d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short' });
        const heavy = day.load > 240;
        const rows = day.items.length ? day.items.map(it => {
          let btn = ''; const ki = it.mins ? planKeys.push(it.key) - 1 : -1;
          if (it.cv) { planItems.push(it); btn = `<button type="button" onclick="startPlanSession(${planItems.length - 1})" class="shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-extrabold text-white" style="background:var(--primary);">ابدأ</button>`; }
          return `<div class="flex items-center justify-between gap-2 p-2 rounded-lg surface-2" style="${pd[it.key] ? 'opacity:.55;' : ''}"><div class="min-w-0 flex-1" ${ki >= 0 ? `onclick="togglePlan(${ki})"` : ''}><p class="text-[11px] font-extrabold truncate">${ki >= 0 ? (pd[it.key] ? '✅' : '⬜') : ''} ${it.icon} ${esc(it.text)}</p><p class="text-[10px] text-muted truncate">${esc(it.sub)}${it.mins ? ' • ~' + it.mins + ' د' : ''}</p></div>${btn}</div>`;
        }).join('') : '<p class="text-[10px] text-muted">يوم خفيف — وقت للراحة أو للمراجعة الحرة.</p>';
        return `<div class="card p-3 space-y-1.5"><div class="flex items-center justify-between"><h4 class="text-xs font-black">${esc(name)}</h4><span class="text-[10px] font-extrabold" style="color:${heavy ? 'var(--danger)' : 'var(--text-muted)'};">${day.load ? '~' + day.load + ' دقيقة' + (heavy ? ' ⚠️ يوم ثقيل' : '') : ''}</span></div>${rows}</div>`;
      }).join('');
    }
    window.togglePlan = i => { const k = planKeys[i]; if (!k) return; const pd = getJSON(STORE.PLAN_DONE, {}); if (pd[k]) delete pd[k]; else pd[k] = true; setJSON(STORE.PLAN_DONE, pd); renderPlan(); };
    window.startPlanSession = i => {
      const it = planItems[i]; if (!it) return;
      switchTool('study');
      const sel = $('pomo-course');
      if ([...sel.options].some(o => o.value === it.cv)) sel.value = it.cv;
      $('pomo-mode').value = '50:f'; pomoApplyMode(); updatePomoLogged();
      toast('جاهز: اضغط «ابدأ» في المؤقت');
    };


    // ===== حفظ/مشاركة الملفات + بناء PDF =====
    const dataUrlToBlob = u => { const bin = atob(u.split(',')[1]), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: 'image/jpeg' }); };
    const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
    async function saveFiles(files) {
      const FS = window.Capacitor?.Plugins?.Filesystem, SH = window.Capacitor?.Plugins?.Share;
      if (FS && SH) {
        try {
          const uris = [];
          for (const f of files) { const r = await FS.writeFile({ path: 'dirasati/' + f.name, data: await blobToB64(f.blob), directory: 'CACHE', recursive: true }); uris.push(r.uri); }
          await SH.share({ title: 'ملفات دراستي', files: uris });
        } catch (e) { if (!/cancel/i.test(e.message || '')) toast('تعذر الحفظ: ' + (e.message || '')); }
        return;
      }
      files.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f.blob); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, i * 400));
    }
    function buildPdf(pages) {
      const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
      const push = b => { if (typeof b === 'string') b = enc.encode(b); parts.push(b); len += b.length; };
      const n = pages.length;
      push('%PDF-1.4\n');
      offs[1] = len; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
      offs[2] = len; push(`2 0 obj\n<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${n} >>\nendobj\n`);
      pages.forEach((p, i) => {
        const pg = 3 + 3 * i, ct = pg + 1, im = pg + 2, s = Math.min(555 / p.w, 802 / p.h);
        const cs = `q ${(p.w * s).toFixed(2)} 0 0 ${(p.h * s).toFixed(2)} ${((595 - p.w * s) / 2).toFixed(2)} ${((842 - p.h * s) / 2).toFixed(2)} cm /Im0 Do Q`;
        offs[pg] = len; push(`${pg} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${ct} 0 R >>\nendobj\n`);
        offs[ct] = len; push(`${ct} 0 obj\n<< /Length ${cs.length} >>\nstream\n${cs}\nendstream\nendobj\n`);
        offs[im] = len; push(`${im} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`); push(p.bytes); push('\nendstream\nendobj\n');
      });
      const total = 3 + 3 * n, xr = len;
      let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
      for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
      push(x + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`);
      return new Blob(parts, { type: 'application/pdf' });
    }

    function enterApp() {
      initNewMessage();
      $('login-screen').classList.add('hidden'); $('app-shell').classList.remove('hidden');
      updateNetUI(); ensureNotifPermission(); hydrateNotifPrefs();
      populateExamCourses(); renderDashboard(); renderCourses(); renderInbox();
      updatePomoLogged(); renderGpa(); calcFinal();
      switchTab('dashboard');
      fetchRealMoodleData(true);
    }

    window.addEventListener('DOMContentLoaded', () => {
      applyPrefs(); hydrateSavedLogin();
      if (getJSON(STORE.SESSION, null)) enterApp();
    });
;
(function(){
const vis=id=>{const e=$(id);return !!e&&!e.classList.contains('hidden')};
const _st=switchTab;switchTab=function(t,x){_st(t,x);document.querySelectorAll('.bnav-btn').forEach(b=>b.classList.toggle('active',b.dataset.tab===t))};
const _oc=window.openCourse;window.openCourse=function(id){const was=vis('course-detail-wrap');_oc(id);if(!was)scrollTo(0,0)};
$('btn-back-courses').addEventListener('click',()=>scrollTo(0,0));
const _rd=renderDashboard;renderDashboard=function(){_rd.apply(this,arguments);try{
 const h=new Date().getHours(),g=h<5?'سهرة موفقة':h<12?'صباح الخير':h<17?'نهارك سعيد':'مساء الخير';
 $('dash-greet').textContent=g+' 👋';
 const cs=getJSON(STORE.COURSES,[]);let p=0,u=0,sc=0;
 cs.forEach(c=>{(c.tasks||[]).forEach(t=>{if(!t.submitted){p++;if(t.dueHours!=null&&t.dueHours>=0&&t.dueHours<48)u++}});sc+=(c.scheduled||[]).length});
 $('hero-stats').innerHTML=[[cs.length,'مساق'],[p,'مطلوب منك'],[u,'عاجل (48س)']].map(x=>`<div class="hstat"><b>${x[0]}</b><span>${x[1]}</span></div>`).join('');
}catch(e){}};
function decorate(){document.querySelectorAll('#courses-grid>.card').forEach(c=>{
 if(c.querySelector('.c-av'))return;const row=c.firstElementChild,main=row&&row.querySelector('[onclick]');if(!main)return;
 const code=(c.querySelector('span')||{}).textContent||'',name=(c.querySelector('h3')||{}).textContent||'';
 let hh=0;for(const ch of code+name)hh=(hh*31+ch.charCodeAt(0))%360;
 const m=code.match(/[A-Za-z\u0600-\u06FF]{1,2}/),a=document.createElement('div');
 a.className='c-av';a.textContent=(m?m[0]:name.trim()[0]||'؟').toUpperCase();
 a.style.background=`linear-gradient(135deg,hsl(${hh} 80% 56%),hsl(${(hh+45)%360} 85% 44%))`;
 a.setAttribute('onclick',main.getAttribute('onclick'));row.insertBefore(a,row.firstChild)})}
const cg=$('courses-grid');if(cg)new MutationObserver(decorate).observe(cg,{childList:true});
/* زر الرجوع / السحب */
function closeTop(){
 if(vis('viewer-modal')){$('viewer-close').click();return true}
 if(vis('notif-center')){closeNC();return true}if(vis('submit-modal')){$('sm-close').click();return true}
 if(vis('app-shell')){
  if(vis('tab-courses')&&vis('course-detail-wrap')){$('btn-back-courses').click();return true}
  if(!vis('tab-dashboard')){switchTab('dashboard');scrollTo(0,0);return true}
 }return false}
const arm=()=>history.pushState({g:1},'');history.replaceState({g:0},'');arm();let last=0;
addEventListener('popstate',()=>{
 if(closeTop()){arm();return}
 if(vis('app-shell')){
  if(Date.now()-last<2000){const A=window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.App;if(A&&A.exitApp)A.exitApp();return}
  last=Date.now();toast('اضغط رجوع مرة ثانية للخروج');arm()}});
let sx=0,sy=0;
addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY},{passive:true});
addEventListener('touchend',e=>{const t=e.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy,w=innerWidth;
 if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.6&&((sx<28&&dx>0)||(sx>w-28&&dx<0)))closeTop()},{passive:true});
})();
;
(function(){
const vis=id=>{const e=$(id);return !!e&&!e.classList.contains('hidden')};
const Q=['خطوة صغيرة كل يوم أفضل من جهد كبير مرة واحدة.','ابدأ بأصعب مادة وأنت في أنشط حالاتك.','25 دقيقة تركيز تكفي لتبدأ. أطلق المؤقت الآن.','التسليم المبكر راحة بال. لا تؤجّل واجب اليوم.','راجع اليوم ما أخذته اليوم، وسيثبت للأبد.','النجاح تراكم عادات صغيرة، وأنت تبنيها الآن.','استراحة قصيرة قرار ذكي لا كسل.'];
const _rd=renderDashboard;renderDashboard=function(){_rd.apply(this,arguments);try{
 let q=$('hero-quote');if(!q){q=document.createElement('p');q.id='hero-quote';q.className='text-blue-100';$('hero-stats').insertAdjacentElement('afterend',q)}
 q.textContent=Q[Math.floor(Date.now()/86400000)%Q.length];}catch(e){}};
let py=null;
addEventListener('touchstart',e=>{py=(scrollY<=0&&vis('app-shell')&&!vis('viewer-modal')&&!vis('submit-modal')&&!vis('notif-center'))?e.touches[0].clientY:null},{passive:true});
addEventListener('touchend',e=>{if(py!=null&&e.changedTouches[0].clientY-py>140){toast('جارٍ التحديث...');$('btn-sync').click()}py=null},{passive:true});
})();
;
const NL='dirasati_v5_notif_log';
function logNotifs(arr){const l=getJSON(NL,[]);arr.forEach(t=>l.unshift({id:Date.now()+'_'+Math.floor(Math.random()*1e5),ts:Date.now(),text:t,read:false}));setJSON(NL,l.slice(0,100));updateBell()}
function typeOf(t){return /واجب/.test(t)?['واجب','#f59e0b']:/كويز|اختبار/.test(t)?['كويز','#ef4444']:/إعلان/.test(t)?['إعلان','#8b5cf6']:/جديد في/.test(t)?['ملف','#06b6d4']:['تنبيه','#3b82f6']}
function ago(ts){const m=Math.round((Date.now()-ts)/60000);return m<1?'الآن':m<60?`قبل ${m} د`:m<1440?`قبل ${Math.round(m/60)} س`:`قبل ${Math.round(m/1440)} يوم`}
function updateBell(){const n=getJSON(NL,[]).filter(x=>!x.read).length,d=$('bell-dot');if(!d)return;d.textContent=n>9?'9+':n;d.classList.toggle('hidden',!n)}
function renderNC(){const l=getJSON(NL,[]);$('nc-list').innerHTML=l.length?l.map(x=>{const[t,c]=typeOf(x.text);return `<div data-id="${x.id}" class="nc-row card p-3.5 flex gap-3 items-start" style="${x.read?'opacity:.55':'border-inline-start:4px solid '+c}"><span class="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold" style="background:${c}22;color:${c}">${t}</span><div class="min-w-0 flex-1"><p class="text-xs font-bold leading-relaxed">${esc(x.text)}</p><p class="text-[10px] text-muted mt-1">${ago(x.ts)}</p></div></div>`}).join(''):'<div class="card p-6 text-center text-xs text-muted leading-relaxed">لا توجد إشعارات بعد.<br>أي جديد (واجب، كويز، إعلان، ملف) سيظهر هنا ويبقى محفوظاً.</div>'}
function openNC(){renderNC();$('notif-center').classList.remove('hidden')}
function closeNC(){$('notif-center').classList.add('hidden');updateBell()}
$('nc-list').addEventListener('click',e=>{const r=e.target.closest('.nc-row');if(!r)return;const l=getJSON(NL,[]);l.forEach(x=>{if(x.id===r.dataset.id)x.read=true});setJSON(NL,l);renderNC()});
$('nc-readall').onclick=()=>{const l=getJSON(NL,[]);l.forEach(x=>x.read=true);setJSON(NL,l);renderNC();updateBell()};
$('nc-clear').onclick=()=>{if(confirm('مسح كل الإشعارات المحفوظة؟')){setJSON(NL,[]);renderNC();updateBell()}};
pushPhoneNotification=async function(title,body,id=null,scheduleAt=null){try{
 const LN=window.Capacitor?.Plugins?.LocalNotifications;
 if(LN){const nid=id?((Math.abs(Number(id))%2000000000)||1):Math.floor(Math.random()*2000000000)+1;
  const n={id:nid,title,body};
  if(scheduleAt&&scheduleAt.getTime()>Date.now())n.schedule={at:scheduleAt,allowWhileIdle:true};
  await LN.schedule({notifications:[n]});return}
 if(!scheduleAt&&'Notification' in window&&Notification.permission==='granted')new Notification(title,{body});
}catch(e){}};
async function checkExact(){try{const LN=window.Capacitor?.Plugins?.LocalNotifications;if(!LN||!LN.checkExactNotificationSetting)return;const r=await LN.checkExactNotificationSetting();if(r.exact_alarm==='denied')toast('فعّل «التنبيهات الدقيقة» من الإعدادات ليصلك تذكير الامتحانات بوقته')}catch(e){}}
async function askExact(){try{const LN=window.Capacitor?.Plugins?.LocalNotifications;if(LN&&LN.changeExactNotificationSetting)await LN.changeExactNotificationSetting();else toast('هذا الإعداد يخص نسخة الأندرويد 12+')}catch(e){toast('تعذّر فتح الإعداد')}}
function testNotif(){pushPhoneNotification('دراستي','إذا وصلك هذا الإشعار فكل شيء يعمل ✓');toast('تم إرسال إشعار تجريبي')}
function rescheduleExams(){getJSON(STORE.EXAMS,[]).forEach(x=>{const at=new Date(new Date(x.date).getTime()-(x.remindHours||24)*3600000);if(!isNaN(at)&&at.getTime()>Date.now())pushPhoneNotification(`تذكير امتحان ${x.type}`,`${x.course} (${x.mode})`,hashId('ex:'+x.id),at)})}
async function renewToken(){try{const raw=localStorage.getItem('dirasati_v5_cred'),s=getJSON(STORE.SESSION,null),sl=getJSON(STORE.SAVED_LOGIN,null);
 if(!raw||!s||!sl||Date.now()-(renewToken.t||0)<60000)return false;renewToken.t=Date.now();
 const pw=decodeURIComponent(escape(atob(raw)));
 const r=await smartFetch(`${s.url}/login/token.php`,10000,2,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:`username=${encodeURIComponent(sl.user)}&password=${encodeURIComponent(pw)}&service=moodle_mobile_app`});
 const d=await r.json();if(d&&d.token){s.token=d.token;setJSON(STORE.SESSION,s);pushSessionToRunner();return true}}catch(e){}return false}
function pushSessionToRunner(){try{const BR=window.Capacitor?.Plugins?.BackgroundRunner,s=getJSON(STORE.SESSION,null);if(BR&&s&&s.token)BR.dispatchEvent({label:'com.dirasati.check',event:'saveSession',details:{url:s.url,token:s.token,userid:s.userid||0}})}catch(e){}}
const _frd=fetchRealMoodleData;fetchRealMoodleData=async function(){const r=await _frd.apply(this,arguments);pushSessionToRunner();updateBell();return r};
const _ea=enterApp;enterApp=function(){_ea.apply(this,arguments);try{updateBell();rescheduleExams();setTimeout(checkExact,3500);setTimeout(pushSessionToRunner,5000)}catch(e){}};