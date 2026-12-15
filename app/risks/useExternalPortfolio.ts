import { useEffect,useState } from "react";
import { supabase } from "@/lib/supabase";
import { readStrategyRows } from "@/lib/strategy-read";
import { serviceRows,type Party,type Assessment,type TableRow } from "@/lib/tprm-portfolio";
export type ExternalPortfolio={state:"loading"|"ready"|"error";services:TableRow[]};
export function useExternalPortfolio(enabled:boolean,day:string,revision:unknown):ExternalPortfolio{
 const [data,setData]=useState<ExternalPortfolio>({state:"loading",services:[]});
 useEffect(()=>{
  if(!enabled)return;
  let live=true;
  void(async()=>{
   const [p,a]=await Promise.all([
    readStrategyRows<Party>((from,to)=>supabase.from("third_parties").select("*",{count:"exact"}).order("id").range(from,to),r=>r.id),
    readStrategyRows<Assessment>((from,to)=>supabase.from("third_party_service_assessments").select("*,third_party_assessment_evidence(*),third_party_assessment_actions(*)",{count:"exact"}).order("id").range(from,to),r=>r.id)
   ]);
   if(live)setData(p.error||a.error?{state:"error",services:[]}:{state:"ready",services:serviceRows(p.data,a.data,day)});
  })().catch(()=>{if(live)setData({state:"error",services:[]});});
  return()=>{live=false};
 },[enabled,day,revision]);
 return data;
}
