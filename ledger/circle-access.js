// No account discovery or delivery. These are scripted replies from fictional people.
const circleAccess = (() => {
  const contacts = [
    { name: 'Alex Park', address: 'alex@orchard.example', art: 'alex' },
    { name: 'Jo Rivera', address: 'jo@orchard.example', art: 'jo' },
    { name: 'Taylor Chen', address: 'taylor@orchard.example' },
    { name: 'Casey Ellis', address: 'casey@orchard.example' },
  ];
  const scopes = { pickup: 'Pickup only', selected: 'Pickup and selected notes' };
  const requests = new Map();
  const approved = (id) => window.careWorkspace ? state?.care.id === id && window.careWorkspace.active() : ['kit', 'sam'].includes(id) || requests.get(id) === 'Active';
  const waiting = () => ([...requests.values()].includes('Pending') ? 'Pending' : '');
  const pending = () => (state.members.some((m) => m.status === 'Pending') ? 'Pending' : '');
  const members = (care) =>
    contacts.map((contact, index) => {
      const active = care.id === 'kit' && index < 2;
      return {
        ...contact,
        subject: care.id,
        grant: 1,
        scope: active ? 'selected' : 'pickup',
        status: active ? 'Active' : null,
      };
    });
  const canInvite = () => state.care.self || !state.care.adult;
  const requestPath = (id) => (id === 'leo' ? 'Parent or guardian' : 'Adult consent');
  // Keep the decision after its scope on short screens and at larger text sizes.
  const reviewPage = (content, actions) =>
    wrap(content + '<footer>' + actions + '</footer>', '', false, 'access-review');
  function careList() {
    const people = ['kit', ...requests.keys()]
      .map((id) => {
        const active = approved(id);
        const current = state.care.id === id;
        return row(
          'care-' + id,
          active ? 'UserRoundCheck' : 'Clock3',
          account.subjects[id].label,
          current ? 'Current' : active ? 'Approved' : requests.get(id),
          active ? 'ok' : '',
        );
      })
      .join('');
    return wrap(
      title('People I care for') + people,
      action('request-access', 'Add a person', 'UserRoundPlus'),
    );
  }
  function requestScreen(id, reply) {
    const subject = account.subjects[id];
    const status = requests.get(id);
    const pending = status === 'Pending';
    const active = approved(id);
    const verifier = subject.adult ? subject.name : 'Orchard Clinic';
    const name = reply
      ? 'Review access'
      : active
        ? 'Access approved'
        : pending
          ? 'Request pending'
          : 'Review request';
    const scope = card(
      line('For', subject.label) +
        line('Requested by', 'Sam Rowan') +
        line('Manage', 'Records, rides and tasks') +
        line('Approval by', verifier) +
        line('Required', subject.adult ? 'Adult consent' : 'Guardian verification') +
        line('Ends', 'On removal or lock'),
    );
    const review = subject.adult
      ? line('Account', verifier)
      : line('Clinic review', 'Identity, legal authority and state privacy rules');
    let actions;
    if (reply)
      actions =
        action('approve-record', 'Mark approved', 'Check') +
        link('deny-record', 'Mark denied');
    else if (active)
      actions = action('open-care', 'Open ' + subject.label) + link('end-care', 'Remove access');
    else if (pending)
      actions =
        action('review-reply', 'Record response', 'MailOpen') +
        link('cancel-request', 'Cancel request');
    else actions = action('send-request', 'Save request locally', 'Send') + link('back', 'Cancel');
    return reviewPage(
      title(name) +
        scope +
        (reply ? review : '') +
        (pending && !reply ? line('Record access', 'None') : ''),
      actions,
    );
  }
  function circleList() {
    const list = state.members
      .map((m, i) =>
        m.status
          ? row(
              'member-' + i,
              m.status === 'Active' ? 'UserRoundCheck' : 'Clock3',
              m.name,
              m.status,
              m.status === 'Active' ? 'ok' : '',
            )
          : '',
      )
      .join('');
    return wrap(
      title('Circle access') +
        (list || card('No caregivers added')) +
        (!canInvite() ? line('Invitations', 'Managed by ' + state.care.name) : ''),
      canInvite() ? action('invite', 'Invite a caregiver', 'UserRoundPlus') : '',
    );
  }
  function inviteScreen() {
    return wrap(
      title('Contacts') +
        state.members
          .map((m, i) =>
            row('member-' + i, m.status ? 'User' : 'UserRoundPlus', m.name, m.status || ''),
          )
          .join(''),
    );
  }
  function memberScreen(i, reply) {
    const m = state.members[i];
    const status = m.status;
    const active = status === 'Active';
    const pending = status === 'Pending';
    const name = reply
      ? 'Invitation response'
      : active
        ? 'Active access'
        : pending
          ? 'Invite pending'
          : 'Review invitation';
    const info = card(
      line('To', m.name) +
        line('Email', m.address) +
        line('About', state.care.label) +
        line('May receive', scopes[m.scope]) +
        line('Record access', 'None') +
        line('Ends', 'On removal or lock'),
    );
    const include = m.scope === 'selected';
    const choice =
      !status && state.care.id === 'kit'
        ? btn(
            'toggle-scope',
            icon(include ? 'CheckSquare' : 'Square', 24) + 'Include selected notes',
            'checkrow',
            'aria-pressed="' + include + '"',
          )
        : '';
    let actions;
    if (reply)
      actions =
        action('accept-invite', 'Mark accepted', 'Check') +
        link('deny-invite', 'Mark declined');
    else if (active)
      actions = action('review-revoke', 'Remove access', 'LockKeyhole') + link('circle', 'Circle');
    else if (pending)
      actions =
        action('reply-invite', 'Record response', 'MailOpen') +
        link('cancel-invite', 'Cancel invitation');
    else actions = action('send-invite', 'Save invitation locally', 'Send') + link('back', 'Cancel');
    return reviewPage(
      title(name) + info + choice + (reply ? line('Account', m.name) : ''),
      actions,
    );
  }
  function screen() {
    if (!state) return;
    switch (page) {
      case 'care-list':
        return careList();
      case 'circle-access':
        return circleList();
      case 'invite':
        return inviteScreen();
      case 'add-person':
        return wrap(
          title('Add a person') +
            (!state.care.self ? row('request-access', 'HandHeart', 'Someone I care for') : '') +
            (canInvite() ? row('invite', 'UserRoundPlus', 'Invite a caregiver') : ''),
        );
      case 'request-access':
        return wrap(
          title('Request access') +
            ['robin', 'leo']
              .map((id) =>
                row(
                  'care-' + id,
                  id === 'robin' ? 'User' : 'ShieldCheck',
                  requestPath(id),
                  requests.get(id) || account.subjects[id].name,
                ),
              )
              .join(''),
        );
      case 'request-denied':
        return wrap(
          title('Request denied') + line('Record access', 'None'),
          action('care-list', 'People I care for'),
        );
      case 'invite-denied':
        return wrap(
          title('Invitation declined') + line('Circle access', 'None'),
          action('circle-access', 'Circle access'),
        );
    }
    const [kind, key] = page.split('-');
    if (kind === 'proxy' || kind === 'response') return requestScreen(key, kind === 'response');
    if (kind === 'member' || kind === 'invited') return memberScreen(+key, kind === 'invited');
    if (kind === 'revoke') {
      const name = state.members[key].name;
      return reviewPage(
        title('Remove access') +
          card(
            line('Remove', name) +
              line('From', state.care.label) +
              line('Future handoffs', 'Blocked') +
              line('Prior copies', 'Unchanged'),
          ),
        action('confirm-revoke', 'Remove access', 'LockKeyhole') + link('back', 'Cancel'),
      );
    }
    if (kind === 'remove')
      return reviewPage(
        title('End care access') +
          card(
            line('For', account.subjects[key].label) +
              line('Remove', 'Sam Rowan') +
              line('Circle invitations', 'Canceled'),
          ),
        action('confirm-end', 'End access', 'LockKeyhole') + link('back', 'Cancel'),
      );
  }
  function handle(key, enter, endAccess) {
    const [kind, id] = page.split('-');
    const chosen = /^care-(kit|robin|leo)$/.exec(key)?.[1];
    if (chosen && ['care-list', 'request-access'].includes(page)) {
      if (chosen === 'kit') enter('kit');
      else go('proxy-' + chosen);
      return true;
    }
    if (['proxy', 'response', 'remove'].includes(kind)) {
      const status = requests.get(id);
      if (kind === 'proxy') {
        if (!status && key === 'send-request') {
          requests.set(id, 'Pending');
          go(page, true);
        } else if (status === 'Pending' && key === 'cancel-request') {
          requests.delete(id);
          go('care-list', true);
        } else if (status === 'Pending' && key === 'review-reply') go('response-' + id);
        else if (status === 'Active' && key === 'open-care') enter(id);
        else if (status === 'Active' && key === 'end-care') go('remove-' + id);
        else return false;
        return true;
      }
      if (
        kind === 'response' &&
        status === 'Pending' &&
        ['approve-record', 'deny-record'].includes(key)
      ) {
        if (key === 'approve-record') {
          requests.set(id, 'Active');
          go('proxy-' + id, true);
        } else {
          requests.delete(id);
          go('request-denied', true);
        }
        return true;
      }
      if (kind === 'remove' && status === 'Active' && key === 'confirm-end') {
        requests.delete(id);
        endAccess(id);
        return true;
      }
    }
    if (key === 'add-person' && state.care.self) {
      go('invite');
      return true;
    }
    if (!['member', 'invited', 'revoke'].includes(kind)) return false;
    const member = state.members?.[id];
    if (!member || member.subject !== state.care.id || !canInvite()) return false;
    if (kind === 'member' && !member.status) {
      if (key === 'toggle-scope' && state.care.id === 'kit') {
        member.scope = member.scope === 'pickup' ? 'selected' : 'pickup';
        render(page, { key }, true);
        $('#announce').textContent = scopes[member.scope];
      } else if (key === 'send-invite') {
        member.status = 'Pending';
        go(page, true);
      } else {
        // Leaving by Back, Cancel or a navigation shortcut abandons the choice.
        member.scope = 'pickup';
        return false;
      }
      return true;
    }
    const remove = (target) => {
      member.status = null;
      member.scope = 'pickup';
      member.grant++;
      clearReview();
      go(target, true);
    };
    if (kind === 'member' && member.status === 'Pending') {
      if (key === 'reply-invite') go('invited-' + id);
      else if (key === 'cancel-invite') remove('circle-access');
      else return false;
      return true;
    }
    if (kind === 'invited' && member.status === 'Pending') {
      if (key === 'accept-invite') {
        member.status = 'Active';
        go('circle-access', true);
      } else if (key === 'deny-invite') remove('invite-denied');
      else return false;
      return true;
    }
    if (member.status === 'Active') {
      if (kind === 'member' && key === 'review-revoke') go('revoke-' + id);
      else if (kind === 'revoke' && key === 'confirm-revoke') remove('circle-access');
      else return false;
      return true;
    }
    return false;
  }
  return { reset: () => requests.clear(), members, pending, waiting, approved, screen, handle };
})();
