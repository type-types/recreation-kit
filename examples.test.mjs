import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)))
test('기본 문제와 진행 멘트의 개수가 일치하고 사진 출처가 있습니다', () => {
  const examples = read('./public/examples.json')
  const cues = read('./cue-defaults.json')
  const laugh = read('./public/laugh.json')
  for (const [game, items] of Object.entries({...examples, laugh})) {
    assert.equal(cues[game].length, items.length, game)
    assert.ok(cues[game].every(line => line.trim() && line.length <= 300), game)
  }
  for (const item of examples.eyes) {
    assert.match(item.file, /^\/faces\/\d{2}\.(jpg|png)$/)
    assert.ok(readFileSync(new URL('./public'+item.file, import.meta.url)).length > 0)
    assert.match(item.source, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
    assert.match(item.licenseUrl, /^https:\/\/creativecommons\.org\/licenses\//)
    assert.ok(item.artist && item.license)
    assert.equal(item.parts.length, 3)
    for (const {x,y,w,h} of item.parts) {
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x+w <= 1 && y+h <= 1)
    }
  }
  for (const item of examples.movie) assert.deepEqual(Object.keys(item).sort(), ['title','year'])
  for (const item of examples.music) assert.deepEqual(Object.keys(item).sort(), ['artist','title'])
})
