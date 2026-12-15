import Link from "next/link";
import s from "./risk-workspace.module.css";
export type WorkspaceView="overview"|"register"|"third-parties"|"methodology";
const tabs:[WorkspaceView,string,string][]=[
 ["overview","اللوحة التنفيذية","/risks"],
 ["register","سجل المخاطر","/risks?view=register"],
 ["third-parties","تقييم الأطراف الخارجية","/risks?view=third-parties"],
 ["methodology","المنهجية ومستوى القبول","/risks?view=methodology"],
];
export default function RiskWorkspaceNav({active,showExternal=true}:{active:WorkspaceView;showExternal?:boolean}){
 return <nav className={s.tabs} aria-label="أقسام إدارة المخاطر">{tabs.filter(([key])=>showExternal||key!=="third-parties").map(([key,label,href])=><Link key={key} href={href} aria-current={active===key?"page":undefined}>{label}</Link>)}</nav>;
}
