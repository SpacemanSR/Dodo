/* Is this a request for one file, or for everything about something? Shared by the app and the web demo.
     "bring me the Riverfest stuff" → "Riverfest"      "market budget" → null */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.SetWords = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const GROUP = /\b(stuff|everything|every ?thing|all (?:of )?(?:the |my |our )?(?:files?|docs?|documents?|materials?|things?)|files|docs|documents|materials|bundle|(?:whole|entire|full) (?:set|folder|project)|the set|the lot)\b/i;
  const LEAD = /^(?:hey |ok |okay )?(?:dodo )?(?:please )?(?:can|could|would) you (?:please )?|^(?:hey |ok |okay )?(?:dodo )?(?:please )?/i;
  const VERB = /^(?:go )?(?:and )?(?:bring|get|fetch|give|show|open|grab|find|pull|round|gather|collect|i need|i want|let me see|where(?:'s| is| are))(?: up| out| together)?(?: me)?(?: up| back)?\s+/i;
  function subject(text) {
    let s = String(text || '').trim(); if (!GROUP.test(s)) return null;
    s = s.replace(LEAD, '').replace(VERB, '').replace(GROUP, ' ').replace(/[.!?]+$/, '').replace(/\bplease\b/gi, ' ');
    let was; do { was = s; s = s.trim().replace(/^(?:all|of|for|about|on|from|with|in|related to|to do with|that has to do with|the|my|our|this|that|and)\b\s*/i, '').replace(/\s*\b(?:for|about|on|from|related|of|the|my|our)$/i, ''); } while (s !== was);
    s = s.replace(/\s+/g, ' ').trim(); return s.length >= 2 ? s : null;
  }
  return { subject };
});
