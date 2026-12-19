import test from "node:test";
import assert from "node:assert/strict";
import { sortEntries, buildArtIndex, cachedArtwork, findArtwork, enrichEntries } from "./watchlist-artwork.mjs";
const entry = (id,createdAt,position) => ({id,title:id,createdAt,position});
test("newest additions first, including assigned positions; imported original order", () => {
  assert.deepEqual(sortEntries([
    entry("legacy2","2026-11-24T03:51:04Z",2), entry("night","2026-12-11T04:41:04Z",null),
    entry("legacy1","2026-11-24T03:51:01Z",1), entry("battlestar","2026-12-19T14:38:05Z",0),
    entry("altered","2026-12-19T14:43:03Z",999),
  ]).map(x=>x.id),["altered","battlestar","night","legacy1","legacy2"]);
});
test("legacy ID prefix does not lose previously matched artwork; conflicting identity never reused",()=>{
  const index=buildArtIndex([{id:"abc",title:"Harley",type:"Series",year:2016,poster:"https://example.com/poster.jpg"}],[],[]);
  assert.equal(cachedArtwork({id:"notion:abc",title:"Harley",type:"",year:""},index).poster,"https://example.com/poster.jpg");
  assert.equal(cachedArtwork({id:"notion:abc",title:"Harley",type:"Movie",year:2016},index),null);
  assert.equal(cachedArtwork({id:"notion:abc",title:"Another title",type:"Series",year:2016},index),null);
});
test("exact type/title/year match finds TMDB artwork and does not return unrelated first result",async()=>{
  const art=await findArtwork({title:"Same",type:"Movie",year:2020},{tmdbKey:"test",fetchImpl:async()=>({ok:true,json:async()=>({results:[{id:1,title:"Same",release_date:"2000-01-01",poster_path:"/wrong.jpg"},{id:2,title:"Same",release_date:"2020-01-01",poster_path:"/right.jpg"}]})})});
  assert.equal(art.poster,"https://image.tmdb.org/t/p/w500/right.jpg");
});
test("TVmaze fallback matches same year; ambiguous titles are not guessed",async()=>{
  const fetchImpl=async()=>({ok:true,json:async()=>[{show:{name:"Same",premiered:"2000-01-01",image:{original:"https://example.com/no.jpg"}}},{show:{name:"Same",premiered:"2020-01-01",image:{original:"https://example.com/yes.jpg"}}}]});
  const art=await findArtwork({title:"Same",type:"Series",year:2020},{fetchImpl});
  assert.equal(art.poster,"https://example.com/yes.jpg");
  assert.equal(await findArtwork({title:"Same",type:"",year:""},{fetchImpl}),null);
});
test("cached successful matches survive outages; unknown titles flagged and lookup budget honored",async()=>{
  let count=0;
  const records=[{id:"notion:1",title:"Known",type:"Series",year:2020},{id:"notion:2",title:"Unknown",type:"Series",year:2021},{id:"notion:3",title:"Other",type:"Series",year:2022}];
  const result=await enrichEntries(records,{previous:[{...records[0],poster:"https://example.com/saved.jpg"}],fetchImpl:async()=>{count++;throw Error("offline")},pauseMs:0,maxLookups:1});
  assert.equal(count,1);
  assert.equal(result[0].poster,"https://example.com/saved.jpg");
  assert.equal(result[1].posterStatus,"needs_review");
  assert.equal(result[2].posterStatus,"needs_review");
});
