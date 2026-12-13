import {notFound} from "next/navigation";
import {TrialPage} from "../roadmap/_pilot/Pilot";
export const metadata={title:"مدار | تجربة متطلبات المشاريع", robots:{index:false,follow:false}};
export default function Page(){
 if(process.env.VERCEL_ENV==="production")notFound();
 return <TrialPage/>;
}
