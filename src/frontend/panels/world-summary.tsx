import * as React from 'react';
import { InfoSummary, type SummaryEntry } from '../ds';
import { WeatherSvg } from '../message/SceneClock';
import { parseSceneClockFromRaw, buildSceneClockView } from '../message/scene-clock';

export function WorldSummary({raw,location}:{raw:string;location:string}){
  const parsed=React.useMemo(()=>parseSceneClockFromRaw(raw),[raw]);
  if(!parsed)return location?<InfoSummary label="当前场景" location={location}/>:null;
  const view=buildSceneClockView(parsed);
  const wx=parsed.atmosphere;
  const fields=parsed.reportedWeather;
  const entries:SummaryEntry[]=[
    {label:'季节',value:parsed.season},{label:'环境',value:parsed.environment}
  ];
  let description=parsed.weather;
  if(wx){
    const rain=fields?.includes('降水')&&wx.降水!=='无';
    const intensity=fields?.includes('强度')&&wx.强度!=='无';
    const precipitation=(rain&&intensity?wx.强度:'')+wx.降水;
    description=fields?.includes('天空')||rain ? view?.weatherLabel||'' : '';
    if(rain&&!intensity)description=wx.降水;
    entries.push(
      {label:'天空',value:fields?.includes('天空')?wx.天空:''},
      {label:'降水',value:fields?.includes('降水')?precipitation:''},
      {label:'风力',value:fields?.includes('风力')?wx.风力+' 级':''},
      {label:'能见度',value:fields?.includes('能见度')?wx.能见度:''},
      {label:'特殊现象',value:wx.特殊.join('、')});
  }
  const date=[parsed.calendar,view?.dateMain,parsed.weekday,parsed.festival].filter(Boolean).join(' · ');
  const time=view?.time?.text;
  const place=parsed.place ? view?.placeFull : parsed.region||location;
  const temp=view?.tempIsNumeric?view.tempText+'C':view?.tempText;
  return <InfoSummary label="当前场景" title={time||date}
    location={place||time&&date?<>{place}{time&&date&&<small>{date}</small>}</>:null}
    icon={view&&description?<WeatherSvg kind={view.weatherKind}/>:null}
    value={temp} description={description} entries={entries}/>;
}
