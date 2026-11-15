Build a page with `scripts/bp_cards.py`:

```python
import sys; sys.path.insert(0, '<this skill dir>/scripts')
from bp_cards import *
c1 = card('demo-q1', 1, 'Absent key', ['Technical'], ['Consolidated server'],
  'The engine sends a status update with no `documentValue`. The document had 1840.5.',
  'Does the value stay?',
  flow(('Server has', [('documentValue', '1840.5', None)]),
       ('Message', [('status', 'Verify', 'warn')]),
       ('Server now (pick)', [('documentValue', '1840.5 (kept)', 'good')]),
       ('Other option', [('documentValue', '(empty)', 'bad')])),
  [('It stays 1840.5', 'Undo: a new contract version.', True), ('It is cleared', 'Wipes data on every update.', False)])
md = page('Demo digest', 'Accept the pick, or name the card to change.', 'Short intro.',
  legend([(['Technical'], ['Consolidated server'])], {'Consolidated server': 'the server that stores every document'}),
  [c1], done=done_cards([('D1 Example', 'Done and listed; veto by number.')]))
write('demo.md', md)
```
