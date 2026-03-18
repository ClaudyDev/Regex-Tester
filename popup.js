document.addEventListener('DOMContentLoaded', () => {
  const patternInput = document.getElementById('pattern-input');
  const testText = document.getElementById('test-text');
  const highlightLayer = document.getElementById('highlight-layer');
  const matchCount = document.getElementById('match-count');
  const explanation = document.getElementById('explanation');
  const groupsSection = document.getElementById('groups-section');
  const groupsContainer = document.getElementById('groups-container');
  const copyRegexBtn = document.getElementById('copy-regex-btn');
  const copyMatchesBtn = document.getElementById('copy-matches-btn');
  const themeToggle = document.getElementById('theme-toggle');
  const themeIconMoon = document.getElementById('theme-icon-moon');
  const themeIconSun = document.getElementById('theme-icon-sun');
  const helpBtn = document.getElementById('help-btn');
  const helpOverlay = document.getElementById('help-overlay');
  const rateBanner = document.getElementById('rate-banner');
  const rateLink = document.getElementById('rate-link');
  const rateDismiss = document.getElementById('rate-dismiss');
  const toast = document.getElementById('toast');
  const flagToggles = document.querySelectorAll('.flag-toggle');

  let debounceTimer = null;
  let currentMatches = [];
  let currentTheme = 'dark';

  initState();

  function initState() {
    chrome.storage.local.get(
      ['theme', 'useCount', 'ratePromptDismissed', 'lastPattern', 'lastFlags', 'lastTestText'],
      (data) => {
        if (data.theme) {
          currentTheme = data.theme;
        }
        applyTheme(currentTheme);

        if (data.lastPattern) {
          patternInput.value = data.lastPattern;
        }
        if (data.lastTestText) {
          testText.value = data.lastTestText;
        }
        if (data.lastFlags) {
          flagToggles.forEach((btn) => {
            const flag = btn.getAttribute('data-flag');
            const isActive = data.lastFlags.includes(flag);
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-checked', String(isActive));
          });
        }

        const useCount = (data.useCount || 0) + 1;
        chrome.storage.local.set({ useCount: useCount });

        if (useCount >= 5 && !data.ratePromptDismissed) {
          rateBanner.style.display = 'flex';
        }

        evaluate();
        patternInput.focus();
      }
    );
  }

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'light') {
      themeIconMoon.style.display = 'none';
      themeIconSun.style.display = 'block';
      themeToggle.setAttribute('aria-label', 'Switch to dark theme');
    } else {
      themeIconMoon.style.display = 'block';
      themeIconSun.style.display = 'none';
      themeToggle.setAttribute('aria-label', 'Switch to light theme');
    }
  }

  function getFlags() {
    let flags = '';
    flagToggles.forEach((btn) => {
      if (btn.classList.contains('active')) {
        flags += btn.getAttribute('data-flag');
      }
    });
    return flags;
  }

  function saveState() {
    chrome.storage.local.set({
      lastPattern: patternInput.value,
      lastFlags: getFlags(),
      lastTestText: testText.value,
      theme: currentTheme
    });
  }

  function debouncedEvaluate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      evaluate();
      saveState();
    }, 150);
  }

  function evaluate() {
    const pattern = patternInput.value;
    const text = testText.value;
    const flags = getFlags();

    currentMatches = [];
    groupsSection.style.display = 'none';

    if (!pattern) {
      highlightLayer.textContent = text;
      matchCount.textContent = '0 matches';
      explanation.textContent = 'Enter a regex pattern to see its explanation.';
      explanation.classList.remove('error-text');
      patternInput.classList.remove('error');
      clearGroups();
      return;
    }

    try {
      new RegExp(pattern, flags);
    } catch (e) {
      patternInput.classList.add('error');
      highlightLayer.textContent = text;
      matchCount.textContent = '0 matches';
      explanation.textContent = e.message.replace(/^Invalid regular expression: /, 'Invalid regex: ');
      explanation.classList.add('error-text');
      clearGroups();
      return;
    }

    patternInput.classList.remove('error');
    explanation.classList.remove('error-text');
    explanation.textContent = explainRegex(pattern);

    if (!text) {
      highlightLayer.textContent = '';
      matchCount.textContent = '0 matches';
      clearGroups();
      return;
    }

    const maxMatches = text.length > 10000 ? 100 : Infinity;

    executeWithTimeout(pattern, flags, text, maxMatches).then((matches) => {
      if (matches === null) {
        highlightLayer.textContent = text;
        matchCount.textContent = '0 matches';
        explanation.textContent = 'Pattern too complex \u2014 try simplifying.';
        explanation.classList.add('error-text');
        clearGroups();
        return;
      }

      currentMatches = matches.map((m) => m.text);
      const count = matches.length;
      matchCount.textContent = count === 1 ? '1 match' : count + ' matches';

      renderHighlights(text, matches);
      renderGroups(matches);
    });
  }

  function executeWithTimeout(pattern, flags, text, maxMatches) {
    return new Promise((resolve) => {
      const worker = new Worker('regex-worker.js');
      const timer = setTimeout(() => {
        worker.terminate();
        resolve(null);
      }, 100);
      worker.onmessage = (e) => {
        clearTimeout(timer);
        worker.terminate();
        if (e.data.error) {
          resolve(null);
        } else {
          resolve(e.data.matches);
        }
      };
      worker.onerror = () => {
        clearTimeout(timer);
        worker.terminate();
        resolve(null);
      };
      worker.postMessage({ pattern: pattern, flags: flags, text: text, maxMatches: maxMatches });
    });
  }

  function renderHighlights(text, matches) {
    while (highlightLayer.firstChild) {
      highlightLayer.removeChild(highlightLayer.firstChild);
    }

    if (matches.length === 0) {
      highlightLayer.textContent = text;
      return;
    }

    const sorted = matches.slice().sort((a, b) => a.index - b.index);
    let lastEnd = 0;

    sorted.forEach((match) => {
      if (match.index < lastEnd) {
        return;
      }
      if (match.index > lastEnd) {
        highlightLayer.appendChild(document.createTextNode(text.slice(lastEnd, match.index)));
      }
      const mark = document.createElement('mark');
      mark.textContent = text.slice(match.index, match.index + match.length);
      highlightLayer.appendChild(mark);
      lastEnd = match.index + match.length;
    });

    if (lastEnd < text.length) {
      highlightLayer.appendChild(document.createTextNode(text.slice(lastEnd)));
    }
  }

  function renderGroups(matches) {
    clearGroups();
    const hasGroups = matches.some((m) => m.groups.length > 0);
    if (!hasGroups) {
      groupsSection.style.display = 'none';
      return;
    }

    groupsSection.style.display = '';
    matches.forEach((match) => {
      match.groups.forEach((g, i) => {
        if (g === undefined) {
          return;
        }
        const item = document.createElement('div');
        item.className = 'group-item';
        const label = document.createElement('span');
        label.className = 'group-label';
        label.textContent = 'Group ' + (i + 1) + ': ';
        const value = document.createElement('span');
        value.className = 'group-value';
        value.textContent = g;
        item.appendChild(label);
        item.appendChild(value);
        groupsContainer.appendChild(item);
      });
    });
  }

  function clearGroups() {
    while (groupsContainer.firstChild) {
      groupsContainer.removeChild(groupsContainer.firstChild);
    }
  }

  function explainRegex(pattern) {
    const tokens = mergeConsecutiveLiterals(tokenize(pattern));
    if (tokens.length === 0) {
      return 'Empty pattern \u2014 matches everything.';
    }
    const parts = tokens.map(describeToken).filter(Boolean);
    if (parts.length === 0) {
      return 'Matches the given pattern.';
    }
    return capitalizeFirst(parts.join(', then ')) + '.';
  }

  function mergeConsecutiveLiterals(tokens) {
    const merged = [];
    for (const token of tokens) {
      const prev = merged[merged.length - 1];
      if (token.type === 'literal' && !token.quantifier &&
          prev && prev.type === 'literal' && !prev.quantifier) {
        prev.value += token.value;
      } else {
        merged.push({ type: token.type, value: token.value, quantifier: token.quantifier, full: token.full });
      }
    }
    return merged;
  }

  function tokenize(pattern) {
    const tokens = [];
    let i = 0;
    while (i < pattern.length) {
      const ch = pattern[i];

      if (ch === '\\' && i + 1 < pattern.length) {
        const next = pattern[i + 1];
        if ('dDwWsSbB'.includes(next)) {
          tokens.push({ type: 'shorthand', value: '\\' + next });
          i += 2;
        } else {
          tokens.push({ type: 'escaped', value: next });
          i += 2;
        }
      } else if (ch === '[') {
        let end = i + 1;
        if (end < pattern.length && pattern[end] === '^') {
          end++;
        }
        if (end < pattern.length && pattern[end] === ']') {
          end++;
        }
        while (end < pattern.length && pattern[end] !== ']') {
          if (pattern[end] === '\\' && end + 1 < pattern.length) {
            end++;
          }
          end++;
        }
        if (end < pattern.length) {
          end++;
        }
        tokens.push({ type: 'charclass', value: pattern.slice(i, end) });
        i = end;
      } else if (ch === '(') {
        let groupType = 'group';
        let skip = 1;
        if (pattern[i + 1] === '?') {
          if (pattern[i + 2] === ':') {
            groupType = 'noncapture';
            skip = 3;
          } else if (pattern[i + 2] === '=') {
            groupType = 'lookahead';
            skip = 3;
          } else if (pattern[i + 2] === '!') {
            groupType = 'neglookahead';
            skip = 3;
          } else if (pattern[i + 2] === '<' && pattern[i + 3] === '=') {
            groupType = 'lookbehind';
            skip = 4;
          } else if (pattern[i + 2] === '<' && pattern[i + 3] === '!') {
            groupType = 'neglookbehind';
            skip = 4;
          }
        }
        let depth = 1;
        let end = i + skip;
        while (end < pattern.length && depth > 0) {
          if (pattern[end] === '\\') {
            end++;
          } else if (pattern[end] === '(') {
            depth++;
          } else if (pattern[end] === ')') {
            depth--;
          }
          end++;
        }
        const inner = pattern.slice(i + skip, end - 1);
        tokens.push({ type: groupType, value: inner, full: pattern.slice(i, end) });
        i = end;
      } else if (ch === '{') {
        const qMatch = pattern.slice(i).match(/^\{(\d+)(,(\d*))?\}/);
        if (qMatch) {
          const lastToken = tokens[tokens.length - 1];
          if (lastToken) {
            lastToken.quantifier = qMatch[0];
          }
          i += qMatch[0].length;
        } else {
          tokens.push({ type: 'literal', value: ch });
          i++;
        }
      } else if (ch === '*' || ch === '+' || ch === '?') {
        const lastToken = tokens[tokens.length - 1];
        if (lastToken && !lastToken.quantifier) {
          lastToken.quantifier = ch;
          if (pattern[i + 1] === '?') {
            lastToken.quantifier += '?';
            i++;
          }
        }
        i++;
      } else if (ch === '|') {
        tokens.push({ type: 'alternation', value: '|' });
        i++;
      } else if (ch === '^') {
        tokens.push({ type: 'anchor', value: '^' });
        i++;
      } else if (ch === '$') {
        tokens.push({ type: 'anchor', value: '$' });
        i++;
      } else if (ch === '.') {
        tokens.push({ type: 'dot', value: '.' });
        i++;
      } else {
        tokens.push({ type: 'literal', value: ch });
        i++;
      }
    }
    return tokens;
  }

  function describeToken(token) {
    let desc = '';

    switch (token.type) {
      case 'literal':
        desc = '"' + token.value + '"';
        break;
      case 'escaped':
        desc = '"' + token.value + '"';
        break;
      case 'dot':
        desc = 'any character';
        break;
      case 'shorthand':
        desc = describeShorthand(token.value);
        break;
      case 'charclass':
        desc = describeCharClass(token.value);
        break;
      case 'anchor':
        desc = token.value === '^' ? 'start of string' : 'end of string';
        break;
      case 'alternation':
        desc = 'or';
        break;
      case 'group':
        desc = 'capture group (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      case 'noncapture':
        desc = 'non-capturing group (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      case 'lookahead':
        desc = 'followed by (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      case 'neglookahead':
        desc = 'not followed by (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      case 'lookbehind':
        desc = 'preceded by (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      case 'neglookbehind':
        desc = 'not preceded by (' + explainRegex(token.value).replace(/\.$/, '') + ')';
        break;
      default:
        desc = '"' + token.value + '"';
    }

    if (token.quantifier) {
      desc += ' ' + describeQuantifier(token.quantifier);
    }

    return desc;
  }

  function describeShorthand(value) {
    const map = {
      '\\d': 'any digit',
      '\\D': 'any non-digit',
      '\\w': 'any word character',
      '\\W': 'any non-word character',
      '\\s': 'any whitespace',
      '\\S': 'any non-whitespace',
      '\\b': 'word boundary',
      '\\B': 'non-word boundary'
    };
    return map[value] || value;
  }

  function describeCharClass(value) {
    const inner = value.slice(1, -1);
    if (inner[0] === '^') {
      return 'any character not in [' + inner.slice(1) + ']';
    }
    if (inner === 'a-z') return 'any lowercase letter';
    if (inner === 'A-Z') return 'any uppercase letter';
    if (inner === 'a-zA-Z') return 'any letter';
    if (inner === '0-9') return 'any digit';
    if (inner === 'a-zA-Z0-9') return 'any alphanumeric character';
    return 'one of [' + inner + ']';
  }

  function describeQuantifier(q) {
    const clean = q.replace(/\?$/, '');
    const lazy = q.endsWith('?') ? ' (lazy)' : '';
    if (clean === '*') return '0 or more times' + lazy;
    if (clean === '+') return '1 or more times' + lazy;
    if (clean === '?') return 'optionally';
    const rangeMatch = clean.match(/^\{(\d+)(,(\d*))?\}$/);
    if (rangeMatch) {
      const min = rangeMatch[1];
      const hasComma = rangeMatch[2] !== undefined;
      const max = rangeMatch[3];
      if (!hasComma) return 'exactly ' + min + ' times' + lazy;
      if (!max) return min + ' or more times' + lazy;
      return 'between ' + min + ' and ' + max + ' times' + lazy;
    }
    return q;
  }

  function capitalizeFirst(str) {
    if (!str) return str;
    return str[0].toUpperCase() + str.slice(1);
  }

  let toastTimer = null;
  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('visible');
    toastTimer = setTimeout(() => {
      toast.classList.remove('visible');
    }, 1500);
  }

  function syncScroll() {
    highlightLayer.scrollTop = testText.scrollTop;
    highlightLayer.scrollLeft = testText.scrollLeft;
  }

  patternInput.addEventListener('input', debouncedEvaluate);
  testText.addEventListener('input', debouncedEvaluate);
  testText.addEventListener('scroll', syncScroll);

  flagToggles.forEach((btn) => {
    btn.addEventListener('click', () => {
      const isActive = btn.classList.toggle('active');
      btn.setAttribute('aria-checked', String(isActive));
      evaluate();
      saveState();
    });
  });

  copyRegexBtn.addEventListener('click', () => {
    const pattern = patternInput.value;
    if (!pattern) return;
    const flags = getFlags();
    const regexStr = '/' + pattern + '/' + flags;
    navigator.clipboard.writeText(regexStr).then(() => {
      showToast('Copied!');
    }).catch(() => {
      showToast('Copy failed');
    });
  });

  copyMatchesBtn.addEventListener('click', () => {
    if (currentMatches.length === 0) return;
    const text = currentMatches.join('\n');
    navigator.clipboard.writeText(text).then(() => {
      showToast('Copied!');
    }).catch(() => {
      showToast('Copy failed');
    });
  });

  themeToggle.addEventListener('click', () => {
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(newTheme);
    saveState();
  });

  helpBtn.addEventListener('click', () => {
    helpOverlay.style.display = 'flex';
  });

  helpOverlay.addEventListener('click', (e) => {
    if (e.target === helpOverlay) {
      helpOverlay.style.display = 'none';
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && helpOverlay.style.display !== 'none') {
      helpOverlay.style.display = 'none';
    }
  });

  rateLink.addEventListener('click', (e) => {
    e.preventDefault();
    const rateUrl = 'https://chromewebstore.google.com/detail/' + chrome.runtime.id;
    chrome.tabs.create({ url: rateUrl });
  });

  rateDismiss.addEventListener('click', () => {
    rateBanner.style.display = 'none';
    chrome.storage.local.set({ ratePromptDismissed: true });
  });
});
