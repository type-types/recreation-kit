import test from 'node:test'
import assert from 'node:assert/strict'
import {luckyCandidates,standings} from './public/awards.js'

function published(teams) {
  return {phase:'published',teams:teams.map(team=>({members:team.map(name=>({name,claimed:false}))}))}
}

test('행운상은 발표 순서 대신 공개된 팀 번호로 1위 소속을 제외한다',()=>{
  const rows=standings({scores:[8,10,5]})
  const info=published([['가','나'],['다','라'],['마','바']])
  assert.deepEqual(rows.map(r=>r.index),[2,0,1])
  assert.deepEqual(luckyCandidates(rows,info,{teams:[['임시'],['편성'],['결과']]}),['마','바','가','나'])
})

test('공동 1위 팀의 모든 조원을 제외하고 전원 동점이면 후보가 없다',()=>{
  const teams=[['가','나'],['다','라'],['마','바'],['사','아']]
  const info=published(teams)
  assert.deepEqual(luckyCandidates(standings({scores:[10,5,10,1]}),info),['사','아','다','라'])
  assert.deepEqual(luckyCandidates(standings({scores:[5,5,5,5]}),info),[])
})

test('공개 명단이 없을 때 완전히 배정된 두 팀의 명단만 사용한다',()=>{
  const names=Array.from({length:20},(_,i)=>String(i+1))
  const roster={count:2,names,teams:[names.slice(0,10),names.slice(10)]}
  const rows=standings({scores:[7,11]})
  const idle={phase:'idle'}
  assert.deepEqual(luckyCandidates(rows,idle,roster),names.slice(0,10))
  for(const info of [null,{phase:'open'},published([['가'],['가']]),published([['가']])]){
    assert.equal(luckyCandidates(rows,info,roster),null)
  }
  for(const teams of [null,[names,[]],[['1','2'],['3','4']]]){
    assert.equal(luckyCandidates(rows,idle,{...roster,teams}),null)
  }
})
