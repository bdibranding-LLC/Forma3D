import assert from 'node:assert/strict'
import test from 'node:test'
import {angles,emptyViews,putPhotos,swapViews,viewPayload,viewSlots} from '../src/photoViews.js'

const photo=(data,key='')=>({data,key,name:'local name'})
const front=photo('F','front.jpg'),left=photo('L'),back=photo('B','back.jpg'),right=photo('R')

test('multi-view submission needs a front and another view, with null gaps preserved',()=>{
 const views=emptyViews()
 assert.deepEqual(angles,['Front','Left','Back','Right'])
 assert.equal(viewPayload(views,false),null)
 assert.equal(viewPayload(views,true),null)
 const one=putPhotos(views,0,[front])
 assert.deepEqual(viewPayload(one,false),{image:'F'})
 assert.equal(viewPayload(one,true),null)
 const two=putPhotos(one,2,[back])
 assert.deepEqual(viewPayload(two,true),{images:['F',null,'B',null]})
 assert.deepEqual(viewPayload(two,false),{image:'F'})
 const sides=putPhotos(views,1,[left,back,right])
 assert.equal(viewPayload(sides,true),null)
 assert.equal(viewPayload(sides,false),null)
})

test('batch selections fill empty angles from the selected view without losing saved references',()=>{
 const views=putPhotos(emptyViews(),2,[back])
 assert.deepEqual(viewSlots(views,1),[1,3,0])
 assert.deepEqual(viewSlots(views,2),[2])
 const filled=putPhotos(views,1,[left,right,front])
 assert.deepEqual(views,[null,null,back,null])
 assert.deepEqual(filled,[front,left,back,right])
 assert.deepEqual(viewPayload(filled,true),{images:['F','L','B','R']})
 assert.throws(()=>putPhotos(views,0,[front,left,back,right]),/empty views/)
 assert.throws(()=>putPhotos(views,2,[front,left]),/empty views/)
 assert.throws(()=>putPhotos(views,0,[front,photo('F')]),/different photo/)
 assert.throws(()=>putPhotos(views,0,[photo('B')]),/different photo/)
})

test('reordering moves the file and its metadata together without changing the previous selection',()=>{
 const views=putPhotos(emptyViews(),0,[front,left,back])
 const swapped=swapViews(views,0,2)
 assert.deepEqual(swapped,[back,left,front,null])
 assert.deepEqual(views,[front,left,back,null])
 const moved=swapViews(swapped,1,3)
 assert.deepEqual(viewPayload(moved,true),{images:['B',null,'F','L']})
 const changed=putPhotos(moved,3,[right])
 assert.deepEqual(viewPayload(changed,true),{images:['B',null,'F','R']})
 assert.deepEqual(viewPayload(putPhotos(changed,0,[null]),true),null)
})
