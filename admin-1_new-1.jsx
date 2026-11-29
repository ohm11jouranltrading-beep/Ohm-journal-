import React, { useState, useEffect, useRef, useMemo } from "react";
import { db, logoutUser } from "./firebase-1";
import { collection, getDocs } from "firebase/firestore";

const ADMIN_EMAILS = ["ohm.1.1jouranltrading@gmail.com"];
const isAdmin = (u) => u && ADMIN_EMAILS.includes(u.email);

/* ── Stats Engine ── */
function calcStats(trades = []) {
  if (!trades.length) return { score:0,wr:0,total:0,count:0,avgRR:"0.0",bestDay:null,worstDay:null,topMistakes:[],topSetups:[],longCount:0,shortCount:0,avgPnl:0,winStreak:0,lossStreak:0,profitFactor:"0.00",sessions:{},gradeMap:{},winTotal:0,lossTotal:0,avgConditions:0,weakConditions:[],strongConditions:[],symbolStats:[],setupStats:[],sessionStats:[],dowStats:[],equityCurve:[],maxDrawdown:0,maxDrawdownPct:0,expectancy:0,wrFirst:0,wrSecond:0,riskFlags:[{level:"low",icon:"ℹ️",text:"لا توجد صفقات مسجّلة بعد"}],largestWin:0,largestLoss:0,avgWin:0,avgLoss:0,winLossRatio:"0.0",totalVolume:0,tradesPerWeek:"0.0",gradeCounts:{},imageCount:0,noSLCount:0,rMultiples:{r1:0,r2:0,r3:0,rNeg:0} };
  const wins = trades.filter(t=>t.pnl>0), losses = trades.filter(t=>t.pnl<0);
  const wr = Math.round((wins.length/trades.length)*100);
  const total = trades.reduce((s,t)=>s+(t.pnl||0),0);
  const avgPnl = total/trades.length;
  const rrs = trades.filter(t=>t.rr>0);
  const avgRR = rrs.length?(rrs.reduce((s,t)=>s+t.rr,0)/rrs.length).toFixed(1):"0.0";
  const byDay={};
  trades.forEach(t=>{byDay[t.date]=(byDay[t.date]||0)+(t.pnl||0);});
  const days=Object.entries(byDay).sort((a,b)=>b[1]-a[1]);
  const bestDay=days[0]?{date:days[0][0],pnl:days[0][1]}:null;
  const worstDay=days[days.length-1]?.pnl<0?{date:days[days.length-1][0],pnl:days[days.length-1][1]}:null;
  const winTotal=wins.reduce((s,t)=>s+t.pnl,0);
  const lossTotal=Math.abs(losses.reduce((s,t)=>s+t.pnl,0))||1;
  const profitFactor=(winTotal/lossTotal).toFixed(2);
  const mist=trades.reduce((s,t)=>s+(t.mistakes?.length||0),0);
  const score=Math.round((wins.length/trades.length)*30+(Math.min(winTotal/lossTotal,3)/3)*30+Math.min(Number(avgRR)/1.5,1)*20+Math.max(0,20-mist*5));
  const mistakes={};trades.forEach(t=>t.mistakes?.forEach(m=>{mistakes[m]=(mistakes[m]||0)+1;}));
  const topMistakes=Object.entries(mistakes).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const bySetup={};trades.forEach(t=>{if(t.setup)bySetup[t.setup]=(bySetup[t.setup]||0)+1;});
  const topSetups=Object.entries(bySetup).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const sessions={};trades.forEach(t=>{if(t.session)sessions[t.session]=(sessions[t.session]||0)+1;});
  const gradeMap={};trades.forEach(t=>{if(t.grade)gradeMap[t.grade]=(gradeMap[t.grade]||0)+1;});
  let ws=0,ls=0,cw=0,cl=0;
  [...trades].sort((a,b)=>(a.date||"").localeCompare(b.date||"")).forEach(t=>{
    if(t.pnl>0){cw++;cl=0;ws=Math.max(ws,cw);}else{cl++;cw=0;ls=Math.max(ls,cl);}
  });
  const condFreq={};trades.forEach(t=>t.conditions?.forEach(cn=>{condFreq[cn]=(condFreq[cn]||0)+1;}));
  const condEntries=Object.entries(condFreq).sort((a,b)=>b[1]-a[1]);
  const strongConditions=condEntries.slice(0,5);
  const weakConditions=[...condEntries].sort((a,b)=>a[1]-b[1]).slice(0,5);
  const avgConditions=trades.length?(trades.reduce((s,t)=>s+(t.conditions?.length||0),0)/trades.length).toFixed(1):0;

  // ── per-dimension performance breakdown helper ──
  const breakdown=(keyFn)=>{
    const map={};
    trades.forEach(t=>{
      const k=keyFn(t); if(!k)return;
      if(!map[k])map[k]={count:0,wins:0,pnl:0,rrSum:0,rrN:0};
      map[k].count++; if(t.pnl>0)map[k].wins++; map[k].pnl+=(t.pnl||0);
      if(t.rr>0){map[k].rrSum+=t.rr;map[k].rrN++;}
    });
    return Object.entries(map).map(([k,v])=>({
      key:k,count:v.count,wr:Math.round(v.wins/v.count*100),
      pnl:v.pnl,avgRR:v.rrN?(v.rrSum/v.rrN).toFixed(1):"0.0"
    })).sort((a,b)=>b.pnl-a.pnl);
  };
  const symbolStats=breakdown(t=>t.symbol);
  const setupStats=breakdown(t=>t.setup);
  const sessionStats=breakdown(t=>t.session);
  const DOW=["الأحد","الإثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
  const dowStats=breakdown(t=>{
    const d=t.date?new Date(t.date):null;
    return d&&!isNaN(d)?DOW[d.getDay()]:null;
  });
  // equity curve — cumulative pnl over sorted trades
  let cum=0;
  const equityCurve=[...trades].sort((a,b)=>(a.date||"").localeCompare(b.date||"")).map(t=>{
    cum+=(t.pnl||0); return {date:t.date,cum};
  });

  // ── max drawdown (peak-to-trough on equity curve) ──
  let peak=0,maxDD=0;
  equityCurve.forEach(p=>{peak=Math.max(peak,p.cum);maxDD=Math.max(maxDD,peak-p.cum);});
  const maxDrawdown=maxDD;
  const maxDrawdownPct=peak>0?Math.round(maxDD/peak*100):0;

  // ── expectancy per trade ($) ──
  const expectancy=avgPnl;

  // ── consistency: split trades chronologically in half, compare win-rate trend ──
  const chronological=[...trades].sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  const half=Math.floor(chronological.length/2);
  const firstHalf=chronological.slice(0,half), secondHalf=chronological.slice(half);
  const wrOf=arr=>arr.length?Math.round(arr.filter(t=>t.pnl>0).length/arr.length*100):0;
  const wrFirst=wrOf(firstHalf), wrSecond=wrOf(secondHalf);

  // ── risk flags (CEO-level warnings) ──
  const riskFlags=[];
  const noSL=trades.filter(t=>!t.sl||t.sl==="0"||t.sl==="").length;
  if(noSL>0)riskFlags.push({level:"high",icon:"🚫",text:`${noSL} صفقة (${Math.round(noSL/trades.length*100)}%) بدون وقف خسارة محدد — مخاطرة غير مُدارة`});
  if(maxDrawdownPct>=30)riskFlags.push({level:"high",icon:"📉",text:`أقصى تراجع (Drawdown) وصل ${maxDrawdownPct}% من القمة — مستوى خطر مرتفع جداً`});
  else if(maxDrawdownPct>=15)riskFlags.push({level:"medium",icon:"📉",text:`أقصى تراجع (Drawdown) ${maxDrawdownPct}% — يحتاج مراقبة`});
  if(ls>=5)riskFlags.push({level:"high",icon:"❄️",text:`سلسلة خسارة متتالية وصلت ${ls} صفقات — يحتاج وقفة ومراجعة نفسية قبل الاستمرار`});
  else if(ls>=3)riskFlags.push({level:"medium",icon:"❄️",text:`سلسلة خسارة ${ls} صفقات متتالية`});
  if(Number(profitFactor)<1)riskFlags.push({level:"high",icon:"💸",text:`Profit Factor أقل من 1 (${profitFactor}) — الحساب يخسر أكثر مما يربح على المدى الطويل`});
  const mistakeRate=trades.length?Math.round(trades.filter(t=>t.mistakes?.length>0).length/trades.length*100):0;
  if(mistakeRate>=40)riskFlags.push({level:"high",icon:"⚠️",text:`${mistakeRate}% من الصفقات فيها خطأ نفسي مسجّل — نمط سلوكي يحتاج تدخل`});
  else if(mistakeRate>=20)riskFlags.push({level:"medium",icon:"⚠️",text:`${mistakeRate}% من الصفقات فيها خطأ نفسي مسجّل`});
  // Overtrading: only a concern when a high-volume day is ALSO a net-losing day
  const byDatePnl={};trades.forEach(t=>{if(t.date){if(!byDatePnl[t.date])byDatePnl[t.date]={count:0,pnl:0};byDatePnl[t.date].count++;byDatePnl[t.date].pnl+=(t.pnl||0);}});
  const overtradeLosingDays=Object.values(byDatePnl).filter(d=>d.count>=5&&d.pnl<0).length;
  if(overtradeLosingDays>0)riskFlags.push({level:"medium",icon:"🔁",text:`${overtradeLosingDays} يوم بتداول مكثف (5+ صفقات) وبخسارة صافية — إفراط تداول فعلي غير صحي`});

  // Revenge trading: a loss immediately followed (same day) by a meaningfully larger position
  const chronoTrades=[...trades].sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  let revengeCount=0;
  for(let i=1;i<chronoTrades.length;i++){
    const prev=chronoTrades[i-1],curr=chronoTrades[i];
    if(prev.date===curr.date&&prev.pnl<0){
      const prevLot=parseFloat(prev.lotSize)||0, currLot=parseFloat(curr.lotSize)||0;
      if(prevLot>0&&currLot>=prevLot*1.5)revengeCount++;
    }
  }
  if(revengeCount>=2)riskFlags.push({level:"high",icon:"🔥",text:`نمط "تداول انتقامي" فعلي: ${revengeCount} حالة زيادة حجم الصفقة مباشرة بعد خسارة بنفس اليوم`});
  else if(revengeCount===1)riskFlags.push({level:"medium",icon:"🔥",text:`حالة واحدة لزيادة حجم الصفقة بعد خسارة — راقب هذا النمط`});

  // ── extra breadth stats ──
  const winsArr=trades.filter(t=>t.pnl>0).map(t=>t.pnl);
  const lossArr=trades.filter(t=>t.pnl<0).map(t=>t.pnl);
  const largestWin=winsArr.length?Math.max(...winsArr):0;
  const largestLoss=lossArr.length?Math.min(...lossArr):0;
  const avgWin=winsArr.length?winsArr.reduce((a,b)=>a+b,0)/winsArr.length:0;
  const avgLoss=lossArr.length?Math.abs(lossArr.reduce((a,b)=>a+b,0)/lossArr.length):0;
  const winLossRatio=avgLoss>0?(avgWin/avgLoss).toFixed(2):"0.00";
  const totalVolume=trades.reduce((s,t)=>s+(parseFloat(t.lotSize)||0),0);
  const allDates=trades.map(t=>t.date).filter(Boolean).sort();
  let tradesPerWeek="0.0";
  if(allDates.length>=2){
    const d1=new Date(allDates[0]),d2=new Date(allDates[allDates.length-1]);
    const weeks=Math.max(1,(d2-d1)/(1000*60*60*24*7));
    tradesPerWeek=(trades.length/weeks).toFixed(1);
  }
  const gradeCounts={};trades.forEach(t=>{if(t.grade)gradeCounts[t.grade]=(gradeCounts[t.grade]||0)+1;});
  const imageCount=trades.filter(t=>t.image).length;
  const rMultiples={
    r3:trades.filter(t=>t.rr>=3).length,
    r2:trades.filter(t=>t.rr>=2&&t.rr<3).length,
    r1:trades.filter(t=>t.rr>=1&&t.rr<2).length,
    rNeg:trades.filter(t=>t.rr<1&&t.pnl<0).length,
  };

  if(wrFirst-wrSecond>=20)riskFlags.push({level:"medium",icon:"📊",text:`نسبة الفوز تراجعت من ${wrFirst}% إلى ${wrSecond}% — الأداء يتراجع بمرور الوقت`});
  if(Number(avgConditions)<24*0.3)riskFlags.push({level:"medium",icon:"📋",text:`متوسط الشروط المحققة قبل الدخول منخفض جداً (${avgConditions}) — دخول عشوائي غير مخطط`});
  if(!riskFlags.length)riskFlags.push({level:"low",icon:"✅",text:"لا توجد تحذيرات حرجة حالياً — الأداء ضمن نطاق مقبول"});

  return {score,wr,total,count:trades.length,avgRR,bestDay,worstDay,topMistakes,topSetups,longCount:trades.filter(t=>t.direction==="L").length,shortCount:trades.filter(t=>t.direction==="S").length,avgPnl,winStreak:ws,lossStreak:ls,profitFactor,sessions,gradeMap,winTotal,lossTotal:Math.abs(losses.reduce((s,t)=>s+t.pnl,0)),avgConditions,weakConditions,strongConditions,symbolStats,setupStats,sessionStats,dowStats,equityCurve,maxDrawdown,maxDrawdownPct,expectancy,wrFirst,wrSecond,riskFlags,largestWin,largestLoss,avgWin,avgLoss,winLossRatio,totalVolume,tradesPerWeek,gradeCounts,imageCount,noSLCount:noSL,rMultiples};
}

const GC={A:"#10B981","A+":"#34D399",B:"#FBBF24","B+":"#FCD34D",C:"#F59E0B",D:"#FB923C",F:"#EF4444"};
const SC={score:"#D97706",wr:"#FB923C",pnl:"#10b981",trades:"#F59E0B",rr:"#f59e0b",pf:"#FCD34D"};

/* ── CSS ── */
const CSS=`
  @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;700;800&display=swap');
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Outfit',sans-serif;background:#080604;color:#fff;overscroll-behavior:none}
  ::-webkit-scrollbar{width:4px;height:4px}
  ::-webkit-scrollbar-track{background:rgba(255,255,255,0.03)}
  ::-webkit-scrollbar-thumb{background:rgba(217,119,6,0.4);border-radius:4px}
  ::-webkit-scrollbar-thumb:hover{background:rgba(217,119,6,0.7)}

  /* ── MATTE DARK BASE (opaque, textured — not see-through glass) ── */
  .glass{
    background:#161006;
    background-image:radial-gradient(circle at 20% 15%,rgba(255,255,255,0.035),transparent 55%);
    backdrop-filter:blur(6px);
    -webkit-backdrop-filter:blur(6px);
    border:1px solid rgba(217,119,6,0.14);
    border-radius:20px;
  }
  .glass-gold{
    background:linear-gradient(135deg,#221A12,#160e04);
    backdrop-filter:blur(6px);
    -webkit-backdrop-filter:blur(6px);
    border:1px solid rgba(217,119,6,0.22);
    border-radius:20px;
  }
  .glass-dark{
    background:#0C0A08;
    backdrop-filter:blur(8px);
    -webkit-backdrop-filter:blur(8px);
    border:1px solid rgba(255,255,255,0.06);
    border-radius:20px;
  }

  /* ── INTERACTIVE CARDS ── */
  .kpi-card{
    transition:transform .25s cubic-bezier(.34,1.56,.64,1), box-shadow .25s ease, border-color .25s ease;
    cursor:pointer;position:relative;overflow:hidden;
  }
  .kpi-card::after{
    content:'';position:absolute;inset:0;border-radius:inherit;
    background:linear-gradient(135deg,rgba(255,255,255,0.04),transparent);
    opacity:0;transition:opacity .25s;pointer-events:none;
  }
  .kpi-card:hover{transform:translateY(-3px) scale(1.015);box-shadow:0 16px 48px rgba(0,0,0,0.4)!important;}
  .kpi-card:hover::after{opacity:1}
  .kpi-card:active{transform:scale(0.98)!important;}

  .stat-glass{
    background:#171310;
    backdrop-filter:blur(6px);
    border:1px solid rgba(255,255,255,0.08);
    border-radius:18px;
    transition:all .25s cubic-bezier(.34,1.56,.64,1);
    overflow:hidden;position:relative;
  }
  .stat-glass::before{
    content:'';position:absolute;top:0;left:0;right:0;height:1px;
    background:linear-gradient(90deg,transparent,rgba(255,255,255,0.12),transparent);
  }
  .stat-glass:hover{border-color:rgba(217,119,6,0.3);box-shadow:0 12px 40px rgba(217,119,6,0.12);}

  /* ── RADAR POINTS INTERACTIVE ── */
  .radar-pt{cursor:pointer;transition:r .2s;}
  .radar-pt:hover{r:7;filter:drop-shadow(0 0 10px #FCD34D)!important;}

  /* ── SHIMMER ANIMATION ── */
  .shimmer{position:relative;overflow:hidden;}
  .shimmer::after{
    content:'';position:absolute;top:0;left:-100%;width:60%;height:100%;
    background:linear-gradient(90deg,transparent,rgba(255,255,255,0.06),transparent);
    animation:sh 3s ease-in-out infinite;pointer-events:none;
  }
  @keyframes sh{0%{left:-100%}60%,100%{left:160%}}

  /* ── GOLD GLOW PULSE ── */
  @keyframes goldPulse{0%,100%{box-shadow:0 0 8px rgba(217,119,6,0.3)}50%{box-shadow:0 0 28px rgba(217,119,6,0.7)}}
  @keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
  @keyframes scoreRing{from{stroke-dashoffset:283}to{stroke-dashoffset:var(--target)}}
  @keyframes popIn{from{opacity:0;transform:scale(0.85)}to{opacity:1;transform:scale(1)}}
  @keyframes floatY{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
  @keyframes rainbowBorder{0%,100%{border-color:rgba(217,119,6,0.4)}33%{border-color:rgba(251,191,36,0.6)}66%{border-color:rgba(180,83,9,0.3)}}

  /* ── WHOOP-STYLE RINGS ── */
  .whoop-ring{animation:scoreRing 1.4s cubic-bezier(.34,1.56,.64,1) .3s both;}
  .whoop-card{
    background:#171310;
    backdrop-filter:blur(8px);
    border:1px solid rgba(255,255,255,0.06);
    border-radius:20px;
    transition:all .28s cubic-bezier(.4,0,.2,1);
    overflow:hidden;
  }
  .whoop-card:hover{border-color:rgba(217,119,6,0.25);transform:translateY(-2px);box-shadow:0 20px 60px rgba(0,0,0,0.4);}

  /* ── ROW HOVER ── */
  .row-hover{transition:background .2s ease, transform .2s ease;}
  .row-hover:hover{background:rgba(217,119,6,0.07)!important;transform:translateX(-3px);}
  .row-hover:hover .avatar-glow{box-shadow:0 0 16px var(--glow,rgba(217,119,6,0.4));transform:scale(1.08);}

  /* ── TABS ── */
  .tab-btn{
    padding:9px 20px;border-radius:10px;border:none;cursor:pointer;
    font-family:inherit;font-size:13px;font-weight:700;letter-spacing:-.01em;
    transition:all .22s cubic-bezier(.34,1.56,.64,1);
  }
  .tab-btn:hover{transform:translateY(-1px);}
  .tab-active{
    background:linear-gradient(135deg,rgba(217,119,6,0.25),rgba(217,119,6,0.12))!important;
    color:#FBBF24!important;border:1px solid rgba(217,119,6,0.35)!important;
    box-shadow:0 4px 16px rgba(217,119,6,0.2);
  }

  /* ── PROGRESS BAR ANIMATED ── */
  .progress-fill{
    animation:fillBar 1.2s cubic-bezier(.34,1.56,.64,1) .2s both;
  }
  @keyframes fillBar{from{width:0}to{width:var(--target-w)}}

  /* ── MODAL GLASSS ── */
  .modal-glass{
    background:#0C0A08;
    backdrop-filter:blur(14px);
    -webkit-backdrop-filter:blur(14px);
    border:1px solid rgba(217,119,6,0.16);
    border-radius:24px;
    box-shadow:0 60px 120px rgba(0,0,0,0.85),0 0 0 1px rgba(255,255,255,0.03) inset;
  }

  /* ══════════════════════════════════════════════ */
  /*  UNIVERSAL INTERACTIVE GLASS SYSTEM             */
  /* ══════════════════════════════════════════════ */

  /* ── CARD HOVER (client cards, KPI tiles, trade thumbnails...) ── */
  .card-hover{
    position:relative;cursor:pointer;overflow:hidden;isolation:isolate;
    transition:transform .32s cubic-bezier(.34,1.56,.64,1), box-shadow .32s ease, border-color .32s ease;
    will-change:transform;
  }
  .card-hover::before{
    content:'';position:absolute;top:0;left:-130%;width:55%;height:100%;
    background:linear-gradient(115deg,transparent,rgba(255,255,255,0.14),transparent);
    transform:skewX(-18deg);transition:left .65s cubic-bezier(.4,0,.2,1);
    pointer-events:none;z-index:2;
  }
  .card-hover:hover{
    transform:translateY(-5px) scale(1.014);
    box-shadow:0 22px 54px rgba(0,0,0,0.45),0 0 26px rgba(217,119,6,0.16);
    border-color:rgba(217,119,6,0.35)!important;
  }
  .card-hover:hover::before{left:135%;}
  .card-hover:active{transform:translateY(-1px) scale(0.985);}

  /* ── BUTTON HOVER (all action buttons) ── */
  .btn-hover{
    cursor:pointer;position:relative;overflow:hidden;
    transition:transform .22s cubic-bezier(.34,1.56,.64,1), filter .22s ease, box-shadow .22s ease;
  }
  .btn-hover::after{
    content:'';position:absolute;inset:0;border-radius:inherit;
    background:radial-gradient(circle at 50% 0%,rgba(255,255,255,0.18),transparent 70%);
    opacity:0;transition:opacity .22s;pointer-events:none;
  }
  .btn-hover:hover{transform:translateY(-2px);filter:brightness(1.18);box-shadow:0 10px 26px rgba(217,119,6,0.22);}
  .btn-hover:hover::after{opacity:1;}
  .btn-hover:active{transform:translateY(0) scale(0.95);}

  /* ── PROFILE TABS (glass pills w/ glowing icons) ── */
  .tab-item{
    position:relative;cursor:pointer;overflow:hidden;flex-shrink:0;
    transition:transform .28s cubic-bezier(.34,1.56,.64,1), background .28s ease, border-color .28s ease, box-shadow .28s ease;
  }
  .tab-item::before{
    content:'';position:absolute;top:0;left:-130%;width:50%;height:100%;
    background:linear-gradient(115deg,transparent,rgba(255,255,255,0.16),transparent);
    transform:skewX(-18deg);transition:left .6s ease;pointer-events:none;
  }
  .tab-item:hover{transform:translateY(-2px);}
  .tab-item:hover::before{left:135%;}
  .tab-item.active{animation:tabGlow 2.4s ease-in-out infinite;}
  .tab-item .tab-ico{transition:filter .28s ease,transform .28s ease,color .28s ease;}
  .tab-item:hover .tab-ico{transform:scale(1.12);}
  @keyframes tabGlow{0%,100%{box-shadow:0 4px 16px rgba(217,119,6,0.14)}50%{box-shadow:0 4px 24px rgba(217,119,6,0.32)}}

  /* ── PULSING SCORE-COLORED GLOW (client list cards) ── */
  .glow-pulse{animation:glowPulseVar 3.2s ease-in-out infinite;}
  @keyframes glowPulseVar{
    0%,100%{box-shadow:0 4px 24px rgba(0,0,0,0.3),0 0 0 1px var(--glow,rgba(217,119,6,0.15)),0 0 0px var(--glow,transparent)}
    50%{box-shadow:0 4px 24px rgba(0,0,0,0.3),0 0 0 1px var(--glow,rgba(217,119,6,0.25)),0 0 22px var(--glow,transparent)}
  }
  .avatar-glow{transition:box-shadow .3s ease,transform .3s ease;}
  .card-hover:hover .avatar-glow{box-shadow:0 0 20px var(--glow,rgba(217,119,6,0.4));transform:scale(1.06);}

  /* ══════════════════════════════════════════════ */
  /*  LIVING PLATFORM — slow ambient life            */
  /* ══════════════════════════════════════════════ */

  /* ── starfield: slow drifting + twinkling dots ── */
  .starfield{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0;}
  .star{position:absolute;border-radius:50%;background:#fff;opacity:.55;box-shadow:0 0 4px rgba(255,255,255,0.6);}
  @keyframes starDrift{0%{transform:translate(0,0)}100%{transform:translate(-36px,26px)}}
  @keyframes starTwinkle{0%,100%{opacity:.15}50%{opacity:.9}}

  /* ── slow breathing pulse for important icons/badges ── */
  .pulse-slow{display:inline-flex;animation:pulseSlow 3.4s ease-in-out infinite;transform-origin:center;}
  @keyframes pulseSlow{0%,100%{transform:scale(1);filter:drop-shadow(0 0 0px currentColor)}50%{transform:scale(1.14);filter:drop-shadow(0 0 8px currentColor)}}

  /* ── slow breathing glow for containers (score arc, cone chart, key cards) ── */
  .breathe{animation:breatheGlow 3.8s ease-in-out infinite;}
  @keyframes breatheGlow{0%,100%{filter:drop-shadow(0 0 2px var(--glow,rgba(217,119,6,.3)))}50%{filter:drop-shadow(0 0 10px var(--glow,rgba(217,119,6,.6)))}}
  .breathe-box{animation:breatheBox 3.8s ease-in-out infinite;}
  @keyframes breatheBox{0%,100%{box-shadow:0 0 8px var(--glow,rgba(217,119,6,.25))}50%{box-shadow:0 0 22px var(--glow,rgba(217,119,6,.55))}}
`;

/* ── Sparkline ── */
function Sparkline({trades,w=100,h=32}){
  if(!trades?.length||trades.length<2)return<div style={{width:w,height:h,display:"flex",alignItems:"center",justifyContent:"center"}}><span style={{fontSize:10,color:"rgba(255,255,255,0.15)"}}>—</span></div>;
  const sorted=[...trades].sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  let cum=0;const pts=sorted.map(t=>{cum+=(t.pnl||0);return cum;});
  const mn=Math.min(...pts),mx=Math.max(...pts),rng=mx-mn||1;
  const isPos=pts[pts.length-1]>=0;
  const col=isPos?"#10b981":"#ef4444";
  const path=pts.map((v,i)=>`${(i/(pts.length-1))*w},${h-((v-mn)/rng)*(h-4)+2}`).join(" L ");
  const area=`M ${path} L ${w},${h} L 0,${h} Z`;
  return(
    <svg width={w} height={h} style={{display:"block",overflow:"visible"}}>
      <defs>
        <linearGradient id={`g${w}${h}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={col} stopOpacity="0.3"/>
          <stop offset="100%" stopColor={col} stopOpacity="0"/>
        </linearGradient>
      </defs>
      <path d={`M ${area}`} fill={`url(#g${w}${h})`}/>
      <polyline fill="none" stroke={col} strokeWidth="1.5" points={pts.map((v,i)=>`${(i/(pts.length-1))*w},${h-((v-mn)/rng)*(h-4)+2}`).join(" ")} strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx={(pts.length-1)/(pts.length-1)*w} cy={h-((pts[pts.length-1]-mn)/rng)*(h-4)+2} r="2.5" fill={col}/>
    </svg>
  );
}

/* ── Equity Cone (funnel-shaped growth visual, replaces plain sparkline at header) ── */
function EquityCone({trades,w=64,h=64}){
  if(!trades?.length)return<div style={{width:w,height:h,display:"flex",alignItems:"center",justifyContent:"center"}}><span style={{fontSize:10,color:"rgba(255,255,255,0.15)"}}>—</span></div>;
  const wins=trades.filter(t=>(t.pnl||0)>0).length;
  const losses=trades.filter(t=>(t.pnl||0)<0).length;
  const flat=trades.length-wins-losses;
  const size=Math.min(w,h);
  const total=wins+losses+flat||1;
  const r=size/2-8,cx=size/2,cy=size/2;
  let cum=-90;
  const toXY=ang=>{const rad=ang*Math.PI/180;return[cx+r*Math.cos(rad),cy+r*Math.sin(rad)];};
  const segs=[{v:wins,c:"#10b981"},{v:losses,c:"#ef4444"},{v:flat,c:"rgba(255,255,255,0.15)"}].filter(s=>s.v>0);
  const arcs=segs.map(s=>{
    const pct=s.v/total,start=cum,end=cum+pct*360;cum=end;
    const large=end-start>180?1:0;
    const [x1,y1]=toXY(start),[x2,y2]=toXY(end);
    const full=pct>=0.999;
    const d=full?`M ${cx-r},${cy} A ${r},${r} 0 1 1 ${cx+r},${cy} A ${r},${r} 0 1 1 ${cx-r},${cy} Z`
                :`M ${cx},${cy} L ${x1},${y1} A ${r},${r} 0 ${large} 1 ${x2},${y2} Z`;
    return {d,color:s.c};
  });
  const wr=Math.round(wins/(wins+losses||1)*100);
  const wrCol=wr>=55?"#10b981":wr>=40?"#f59e0b":"#ef4444";
  return(
    <div style={{position:"relative",width:size,height:size}}>
      <svg width={size} height={size}>
        {arcs.map((a,i)=><path key={i} d={a.d} fill={a.color} stroke="#171310" strokeWidth="2.5"/>)}
        <circle cx={cx} cy={cy} r={r*0.56} fill="#171310"/>
      </svg>
      <div className="breathe" style={{"--glow":`${wrCol}80`,position:"absolute",inset:0,borderRadius:"50%"}}/>
      <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
        <span style={{fontSize:size*0.24,fontWeight:900,color:wrCol,fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}>{wr}%</span>
        <span style={{fontSize:size*0.09,fontWeight:700,color:"rgba(255,255,255,0.3)",letterSpacing:".05em"}}>WIN</span>
      </div>
    </div>
  );
}

/* ── Starfield (slow drifting + twinkling background) ── */
function Starfield({count=50}){
  const stars=useMemo(()=>Array.from({length:count},(_,i)=>({
    id:i,
    top:Math.random()*100,
    left:Math.random()*100,
    size:Math.random()*2.2+0.6,
    dur:Math.random()*50+35,
    delay:-(Math.random()*40),
    tDur:Math.random()*3.5+2.5,
    tDelay:-(Math.random()*5),
  })),[count]);
  return(
    <div className="starfield" aria-hidden="true">
      {stars.map(s=>(
        <div key={s.id} className="star" style={{
          top:`${s.top}%`,left:`${s.left}%`,width:s.size,height:s.size,
          animation:`starDrift ${s.dur}s linear ${s.delay}s infinite alternate, starTwinkle ${s.tDur}s ease-in-out ${s.tDelay}s infinite`,
        }}/>
      ))}
    </div>
  );
}
function ScoreArc({score=0,size=96}){
  const s=Number.isFinite(score)?score:0;
  const r=size/2-10;const circ=2*Math.PI*r;
  const col=s>=70?"#10b981":s>=45?"#f59e0b":"#ef4444";
  const glow=s>=70?"rgba(16,185,129,0.4)":s>=45?"rgba(245,158,11,0.4)":"rgba(239,68,68,0.4)";
  const lbl=s>=70?"ELITE":s>=45?"GOOD":"WEAK";
  return(
    <div style={{position:"relative",width:size,height:size}}>
      <svg width={size} height={size} style={{transform:"rotate(-90deg)"}}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="8"/>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={col} strokeWidth="8"
          strokeDasharray={circ} strokeDashoffset={circ*(1-s/100)}
          strokeLinecap="round" style={{filter:`drop-shadow(0 0 6px ${glow})`,transition:"stroke-dashoffset 1.2s cubic-bezier(.4,0,.2,1)"}}/>
      </svg>
      <div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
        <span style={{fontSize:size*0.23,fontWeight:900,color:col,fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}>{s}</span>
        <span style={{fontSize:size*0.1,fontWeight:700,color:col+"80",letterSpacing:".1em",marginTop:2}}>{lbl}</span>
      </div>
    </div>
  );
}

/* ── Equity Curve (full chart with grid + labels) ── */
/* ══════════════════════════════════════════════════════════
   NEW PROFILE UI — Apple-style light design (Overview / Trades / Analysis / Psychology)
   ══════════════════════════════════════════════════════════ */
/* ══════════════════════════════════════════════════════════
   MOCK DATA — shared by Overview & Trades tabs
   ══════════════════════════════════════════════════════════ */
function makeMockTrades() {
  const symbols = ["XAUUSD", "EURUSD", "GBPUSD", "US30", "NAS100"];
  const setups = ["اختراق نطاق", "ارتداد سيولة", "انعكاس هيكلي", "استمرار اتجاه"];
  const sessions = ["لندن", "نيويورك", "التقاء لندن-نيويورك", "آسيوية"];
  const mistakesPool = ["دخول مبكر", "بدون وقف خسارة", "حجم كبير", "خروج مبكر", "تجاهل الخبر"];
  const grades = ["A+", "A", "B+", "B", "C", "D"];
  let seed = 42;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const trades = [];
  const start = new Date(2026, 4, 1);
  for (let i = 0; i < 90; i++) {
    const date = new Date(start.getTime() + i * 18 * 3600 * 1000);
    const win = rnd() < 0.56;
    const rr = win ? +(0.8 + rnd() * 3.2).toFixed(1) : +(0.2 + rnd() * 0.9).toFixed(1);
    const riskAmt = 40 + rnd() * 60;
    let pnl = win ? +(riskAmt * rr).toFixed(0) : -+(riskAmt * (0.5 + rnd() * 0.6)).toFixed(0);
    if (rnd() < 0.08) pnl = win ? 120 : -80; // seed a few duplicate values for anomaly detection demo
    const noSL = rnd() < 0.1;
    const nMistakes = rnd() < 0.22 ? 1 + Math.floor(rnd() * 2) : 0;
    trades.push({
      id: i,
      date: date.toISOString().slice(0, 10),
      symbol: symbols[Math.floor(rnd() * symbols.length)],
      setup: setups[Math.floor(rnd() * setups.length)],
      session: sessions[Math.floor(rnd() * sessions.length)],
      direction: rnd() < 0.55 ? "L" : "S",
      pnl, rr, sl: noSL ? "" : "1.0000", tp: rnd() < 0.85 ? "1.0000" : "",
      grade: grades[Math.floor(rnd() * (win ? 4 : 6))],
      mistakes: Array.from({ length: nMistakes }, () => mistakesPool[Math.floor(rnd() * mistakesPool.length)]),
      conditions: Array.from({ length: Math.floor(6 + rnd() * 14) }),
      lotSize: (0.5 + rnd() * 2).toFixed(2),
      hasImage: rnd() < 0.4,
    });
  }
  return trades.sort((a, b) => b.date.localeCompare(a.date));
}

/* ══════════════════════════════════════════════════════════
   MOCK DATA — realistic trader case-study dataset
   ══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   STATS ENGINE (condensed)
   ══════════════════════════════════════════════════════════ */
function computeStats(trades) {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl < 0);
  const wr = Math.round((wins.length / trades.length) * 100);
  const total = trades.reduce((s, t) => s + t.pnl, 0);
  const winTotal = wins.reduce((s, t) => s + t.pnl, 0);
  const lossTotal = Math.abs(losses.reduce((s, t) => s + t.pnl, 0)) || 1;
  const profitFactor = (winTotal / lossTotal);
  const avgRR = trades.reduce((s, t) => s + t.rr, 0) / trades.length;
  const avgWin = wins.length ? winTotal / wins.length : 0;
  const avgLoss = losses.length ? lossTotal / losses.length : 0;
  const largestWin = wins.length ? Math.max(...wins.map(t => t.pnl)) : 0;
  const largestLoss = losses.length ? Math.min(...losses.map(t => t.pnl)) : 0;
  let cum = 0;
  const equityCurve = sorted.map(t => { cum += t.pnl; return { date: t.date, cum }; });
  let peak = 0, maxDD = 0;
  equityCurve.forEach(p => { peak = Math.max(peak, p.cum); maxDD = Math.max(maxDD, peak - p.cum); });
  const maxDrawdownPct = peak > 0 ? Math.round((maxDD / peak) * 100) : 0;
  let ws = 0, ls = 0, cw = 0, cl = 0;
  sorted.forEach(t => { if (t.pnl > 0) { cw++; cl = 0; ws = Math.max(ws, cw); } else { cl++; cw = 0; ls = Math.max(ls, cl); } });
  const noSL = trades.filter(t => !t.sl).length;
  const mistakeRate = Math.round((trades.filter(t => t.mistakes.length > 0).length / trades.length) * 100);
  const avgConditions = trades.reduce((s, t) => s + t.conditions.length, 0) / trades.length;

  const breakdown = keyFn => {
    const map = {};
    trades.forEach(t => {
      const k = keyFn(t);
      if (!map[k]) map[k] = { count: 0, wins: 0, pnl: 0, rrSum: 0 };
      map[k].count++; if (t.pnl > 0) map[k].wins++; map[k].pnl += t.pnl; map[k].rrSum += t.rr;
    });
    return Object.entries(map).map(([k, v]) => ({
      key: k, count: v.count, wr: Math.round((v.wins / v.count) * 100),
      pnl: v.pnl, avgRR: (v.rrSum / v.count).toFixed(1),
    })).sort((a, b) => b.pnl - a.pnl);
  };
  const symbolStats = breakdown(t => t.symbol);
  const setupStats = breakdown(t => t.setup);

  // session x day-of-week matrix
  const DOW = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
  const sessions = [...new Set(trades.map(t => t.session))];
  const matrix = sessions.map(s => DOW.map((_, di) => {
    const rows = trades.filter(t => t.session === s && new Date(t.date).getDay() === di);
    const pnl = rows.reduce((a, t) => a + t.pnl, 0);
    return { session: s, day: DOW[di], pnl, count: rows.length };
  }));

  const rMultiples = {
    r3: trades.filter(t => t.rr >= 3).length,
    r2: trades.filter(t => t.rr >= 2 && t.rr < 3).length,
    r1: trades.filter(t => t.rr >= 1 && t.rr < 2).length,
    rNeg: trades.filter(t => t.rr < 1 && t.pnl < 0).length,
  };

  const longTrades = trades.filter(t => t.direction === "L");
  const shortTrades = trades.filter(t => t.direction === "S");
  const dirStat = arr => ({
    count: arr.length,
    wr: arr.length ? Math.round((arr.filter(t => t.pnl > 0).length / arr.length) * 100) : 0,
    pnl: arr.reduce((a, t) => a + t.pnl, 0),
  });
  const longShort = { long: dirStat(longTrades), short: dirStat(shortTrades) };

  // ── grade distribution ──
  const gradeMap = {};
  trades.forEach(t => { gradeMap[t.grade] = (gradeMap[t.grade] || 0) + 1; });

  // ── weekly buckets (discipline % + SL protection %) ──
  const CONDITIONS_MAX = 20;
  const t0 = new Date(sorted[0].date).getTime();
  const weekOf = d => Math.floor((new Date(d).getTime() - t0) / (7 * 86400000));
  const weekBuckets = {};
  sorted.forEach(t => {
    const w = weekOf(t.date);
    if (!weekBuckets[w]) weekBuckets[w] = { conds: 0, n: 0, withSL: 0 };
    weekBuckets[w].conds += t.conditions.length;
    weekBuckets[w].n++;
    if (t.sl) weekBuckets[w].withSL++;
  });
  const weekKeys = Object.keys(weekBuckets).map(Number).sort((a, b) => a - b);
  const weeklyDiscipline = weekKeys.map(w => ({
    week: w + 1, pct: Math.round((weekBuckets[w].conds / weekBuckets[w].n / CONDITIONS_MAX) * 100),
  }));
  const weeklySL = weekKeys.map(w => ({
    week: w + 1, pct: Math.round((weekBuckets[w].withSL / weekBuckets[w].n) * 100),
  }));

  // ── lot size series (chronological) ──
  const lotSeries = sorted.map(t => ({ date: t.date, lot: parseFloat(t.lotSize) }));
  const avgLot = lotSeries.reduce((a, l) => a + l.lot, 0) / (lotSeries.length || 1);

  // ── consistency: first half vs second half win rate ──
  const half = Math.floor(sorted.length / 2);
  const wrOf = arr => arr.length ? Math.round((arr.filter(t => t.pnl > 0).length / arr.length) * 100) : 0;
  const wrFirst = wrOf(sorted.slice(0, half)), wrSecond = wrOf(sorted.slice(half));

  const riskFlags = [];
  if (noSL > 0) riskFlags.push({ level: "high", icon: <Icon name="ban" size={14} color={RED} />, text: `${noSL} صفقة بدون وقف خسارة — مخاطرة غير مُدارة` });
  if (maxDrawdownPct >= 20) riskFlags.push({ level: "medium", icon: <Icon name="trendDown" size={14} color={AMBER} />, text: `أقصى تراجع ${maxDrawdownPct}% من القمة — يحتاج مراقبة` });
  if (ls >= 4) riskFlags.push({ level: "high", icon: <Icon name="activity" size={14} color={RED} />, text: `سلسلة خسارة ${ls} صفقات متتالية — يستدعي وقفة ومراجعة` });
  if (Number(profitFactor) < 1) riskFlags.push({ level: "high", icon: <Icon name="dollarSign" size={14} color={RED} />, text: `Profit Factor أقل من 1 — الحساب يخسر أكثر مما يربح` });
  if (mistakeRate >= 20) riskFlags.push({ level: "medium", icon: <Icon name="warning" size={14} color={AMBER} />, text: `${mistakeRate}% من الصفقات فيها خطأ نفسي مسجّل` });
  if (!riskFlags.length) riskFlags.push({ level: "low", icon: <Icon name="check" size={14} color={GREEN} />, text: "لا توجد تحذيرات حرجة حالياً" });

  const score = Math.round(
    (wins.length / trades.length) * 30 +
    (Math.min(profitFactor, 3) / 3) * 30 +
    Math.min(avgRR / 1.5, 1) * 20 +
    Math.max(0, 20 - mistakeRate / 5)
  );

  const bestDay = [...equityCurve].length ? sorted.reduce((best, t) => {
    return !best || t.pnl > best.pnl ? t : best;
  }, null) : null;
  const worstDay = sorted.reduce((w, t) => (!w || t.pnl < w.pnl ? t : w), null);

  return {
    wr, total, count: trades.length, profitFactor, avgRR, avgWin, avgLoss,
    largestWin, largestLoss, equityCurve, maxDD, maxDrawdownPct, winStreak: ws, lossStreak: ls,
    noSL, mistakeRate, avgConditions, symbolStats, setupStats, matrix, sessions, DOW,
    rMultiples, riskFlags, score, bestDay, worstDay, sorted, longShort,
    gradeMap, weeklyDiscipline, weeklySL, lotSeries, avgLot, wrFirst, wrSecond,
  };
}

/* ══════════════════════════════════════════════════════════
   SHARED UI PRIMITIVES
   ══════════════════════════════════════════════════════════ */
const GOLD = "#007AFF", GOLD_LIGHT = "#409CFF", GREEN = "#30D158", RED = "#FF453A", AMBER = "#FFD60A", CYAN = "#5AC8FA";
const font = "'IBM Plex Sans Arabic', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", mono = "'SF Mono', 'IBM Plex Mono', ui-monospace, monospace";

/* ── Decorated icon badge — supports circle / hex / shield / seal frames, with optional alert rings ── */
/* ── Simple glowing pulsing icon badge (used by Trades tab header/modal) ── */
function GlowIcon({ icon, color, size = 40 }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.46, background: `radial-gradient(circle,${color}35,${color}08 70%)`,
      border: `1px solid ${color}55`, boxShadow: `0 0 14px ${color}50, 0 0 30px ${color}20`,
      animation: "iconPulse 3s ease-in-out infinite",
    }}>{icon}</div>
  );
}

/* ══════════════════════════════════════════════════════════
   APPLE-STYLE MOTION & GESTURES
   ══════════════════════════════════════════════════════════ */
/* Apple's standard easing curves */
const EASE_STANDARD = "cubic-bezier(0.25, 0.1, 0.25, 1)";      // default UIView animation
const EASE_OUT = "cubic-bezier(0.32, 0.72, 0, 1)";              // sheet / drawer present
const EASE_SPRING = "cubic-bezier(0.34, 1.3, 0.64, 1)";         // subtle overshoot

/* Press feedback: scales down + dims slightly while held, exactly like UIKit buttons */
function Pressable({ children, onClick, style, scale = 0.96, disabled, as = "button", ...rest }) {
  const [pressed, setPressed] = useState(false);
  const Tag = as;
  const release = () => setPressed(false);
  return (
    <Tag
      onClick={disabled ? undefined : onClick}
      onPointerDown={() => !disabled && setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      disabled={as === "button" ? disabled : undefined}
      style={{
        border: "none", background: "transparent", font: "inherit", color: "inherit", padding: 0,
        cursor: disabled ? "default" : "pointer", WebkitTapHighlightColor: "transparent",
        touchAction: "manipulation", userSelect: "none",
        ...style,
        transform: `${style?.transform ? style.transform + " " : ""}scale(${pressed && !disabled ? scale : 1})`,
        opacity: disabled ? 0.4 : pressed ? 0.85 : (style?.opacity ?? 1),
        transition: `transform .22s ${EASE_SPRING}, opacity .18s ${EASE_STANDARD}${style?.transition ? ", " + style.transition : ""}`,
      }}
      {...rest}
    >{children}</Tag>
  );
}

/* Drag-to-dismiss: tracks a pointer drag along one axis with iOS rubber-banding past the edge */
function useDragDismiss({ onDismiss, axis = "x", direction = 1, threshold = 80, velocityThreshold = 0.5 }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const state = useRef({ start: 0, last: 0, lastTime: 0, velocity: 0, active: false });

  const coord = e => (axis === "x" ? e.clientX : e.clientY);

  const onPointerDown = e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    state.current = { start: coord(e), last: coord(e), lastTime: performance.now(), velocity: 0, active: true };
    setDragging(true);
  };
  const onPointerMove = e => {
    if (!state.current.active) return;
    const now = performance.now();
    const pos = coord(e);
    const dt = now - state.current.lastTime;
    if (dt > 0) state.current.velocity = (pos - state.current.last) / dt;
    state.current.last = pos;
    state.current.lastTime = now;

    let delta = (pos - state.current.start) * direction;
    // rubber-band when dragging the "wrong" way
    if (delta < 0) delta = delta / 3.5;
    setOffset(delta);
  };
  const end = () => {
    if (!state.current.active) return;
    state.current.active = false;
    setDragging(false);
    const v = state.current.velocity * direction;
    if (offset > threshold || v > velocityThreshold) {
      onDismiss();
    }
    setOffset(0);
  };

  return {
    offset: Math.max(0, offset),
    dragging,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onPointerLeave: end,
    },
  };
}

function IconFrame({ icon, color, shape, size = 40, alert = false }) {
  const whiteIcon = React.isValidElement(icon) ? React.cloneElement(icon, { color: "#fff" }) : icon;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <div style={{
        width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center",
        borderRadius: size * 0.26, background: color,
      }}>{whiteIcon}</div>
      {alert && (
        <span style={{
          position: "absolute", top: -2, right: -2, width: 10, height: 10, borderRadius: "50%",
          background: RED, border: "2px solid #F2F2F7",
        }} />
      )}
    </div>
  );
}

function SectionHead({ icon, color, title, subtitle, info, alert = false }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
      <IconFrame icon={icon} color={color} alert={alert} />
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <p style={{ fontSize: 15, fontWeight: 600, color: "#1D1D1F", letterSpacing: "-.01em" }}>{title}</p>
          {info && <InfoDot text={info} />}
        </div>
        {subtitle && <p style={{ fontSize: 12, color: "rgba(60,60,67,0.6)", marginTop: 2, fontWeight: 400 }}>{subtitle}</p>}
      </div>
    </div>
  );
}


function InfoDot({ text }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex" }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          width: 17, height: 17, borderRadius: "50%", border: "none",
          background: "rgba(120,120,128,0.18)", color: "rgba(60,60,67,0.7)",
          fontSize: 10, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center",
          justifyContent: "center", fontFamily: font, transition: "background .15s", flexShrink: 0,
        }}
      >i</button>
      {open && (
        <div style={{
          position: "absolute", top: 24, left: 0, zIndex: 40, width: 232,
          background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.08)", borderRadius: 12,
          padding: "12px 14px", boxShadow: "0 8px 30px rgba(0,0,0,0.15)",
          animation: "popIn .15s ease",
        }}>
          <p style={{ fontSize: 12, lineHeight: 1.5, color: "rgba(60,60,67,0.75)", fontWeight: 400 }}>{text}</p>
        </div>
      )}
    </div>
  );
}

function PanelHead({ icon, title, info, right }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 15, color: "rgba(60,60,67,0.7)" }}>{icon}</span>
        <p style={{ fontSize: 13.5, color: "#1D1D1F", fontWeight: 600, letterSpacing: "-.01em" }}>{title}</p>
        {info && <InfoDot text={info} />}
      </div>
      {right}
    </div>
  );
}

/* ── Insufficient-data guard for statistically fragile tools ── */
const MIN_TRADES_ADVANCED = 25;
function InsufficientData({ needed = MIN_TRADES_ADVANCED, current, label }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: "36px 16px", textAlign: "center" }}>
      <IconFrame icon={<Icon name="clipboard" size={17} color={GOLD_LIGHT} />} color={GOLD_LIGHT} size={44} />
      <p style={{ fontSize: 12.5, color: "rgba(60,60,67,0.6)", fontWeight: 400, maxWidth: 300, lineHeight: 1.6 }}>
        {label || "بيانات غير كافية بعد لهالتحليل"} — متوفر حالياً {current} صفقة من أصل {needed} على الأقل مطلوبة لنتيجة موثوقة.
      </p>
      <div style={{ width: 160, height: 4, borderRadius: 2, background: "rgba(120,120,128,0.24)" }}>
        <div style={{ width: `${Math.min(100, Math.round(current / needed * 100))}%`, height: "100%", borderRadius: 2, background: GOLD }} />
      </div>
    </div>
  );
}

function Panel({ children, glow, span }) {
  return (
    <div style={{
      background: "rgba(255,255,255,0.88)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)",
      border: "1px solid rgba(0,0,0,0.06)",
      borderRadius: 18, padding: "20px 22px", position: "relative", overflow: "hidden",
      gridColumn: span ? `span ${span}` : undefined,
      boxShadow: "0 1px 3px rgba(0,0,0,0.04), 0 8px 20px rgba(0,0,0,0.05)",
    }}>
      {children}
    </div>
  );
}

/* ── Hero score ring ── */
function ScoreRing({ score, size = 108 }) {
  const r = size / 2 - 11, circ = 2 * Math.PI * r;
  const col = score >= 70 ? GREEN : score >= 45 ? AMBER : RED;
  const lbl = score >= 70 ? "ELITE" : score >= 45 ? "GOOD" : "WEAK";
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth="9" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="9"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - score / 100)} strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 10px ${col}aa)`, transition: "stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1)" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontSize: size * 0.26, fontWeight: 900, color: col, fontFamily: mono, lineHeight: 1 }}>{score}</span>
        <span style={{ fontSize: size * 0.1, fontWeight: 800, color: col + "90", letterSpacing: ".14em", marginTop: 3 }}>{lbl}</span>
      </div>
    </div>
  );
}

/* ── Hero KPI chip ── */
function KpiChip({ icon, label, value, color, sub }) {
  return (
    <div style={{
      flex: "1 1 150px", background: "rgba(0,0,0,0.025)", border: "1px solid rgba(0,0,0,0.06)",
      borderRadius: 16, padding: "14px 16px", position: "relative", overflow: "hidden",
    }}>
      <div style={{ position: "absolute", top: -26, right: -26, width: 80, height: 80, borderRadius: "50%", background: `${color}10` }} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <span style={{ fontSize: 13 }}>{icon}</span>
        <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>{label}</span>
      </div>
      <p style={{ fontSize: 24, fontWeight: 900, color, fontFamily: mono, letterSpacing: "-.02em", lineHeight: 1 }}>{value}</p>
      {sub && <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.32)", marginTop: 5, fontWeight: 500 }}>{sub}</p>}
    </div>
  );
}

/* ── Interactive equity chart with hover tracking ── */
function EquityChart({ data, h = 210 }) {
  const [hov, setHov] = useState(null);
  const w = 780, padL = 50, padR = 14, padT = 14, padB = 26;
  const vals = data.map(d => d.cum);
  const mn = Math.min(0, ...vals), mx = Math.max(0, ...vals), rng = mx - mn || 1;
  const x = i => padL + (i / (data.length - 1)) * (w - padL - padR);
  const y = v => padT + (1 - (v - mn) / rng) * (h - padT - padB);
  const isPos = vals[vals.length - 1] >= 0;
  const col = isPos ? GREEN : RED;
  const linePts = data.map((d, i) => `${x(i)},${y(d.cum)}`).join(" ");
  const areaPts = `${x(0)},${y(0)} ` + data.map((d, i) => `${x(i)},${y(d.cum)}`).join(" ") + ` ${x(data.length - 1)},${y(0)}`;
  const gridVals = [mn, mn + rng * .25, mn + rng * .5, mn + rng * .75, mx];
  const step = Math.max(1, Math.floor(data.length / 7));

  const onMove = e => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * w;
    let idx = Math.round(((px - padL) / (w - padL - padR)) * (data.length - 1));
    idx = Math.max(0, Math.min(data.length - 1, idx));
    setHov(idx);
  };
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: h, display: "block", overflow: "visible", cursor: "crosshair" }}
        onMouseMove={onMove} onMouseLeave={() => setHov(null)}>
        <defs>
          <linearGradient id="eqFillPreview" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={col} stopOpacity="0.32" />
            <stop offset="100%" stopColor={col} stopOpacity="0" />
          </linearGradient>
        </defs>
        {gridVals.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} stroke="rgba(0,0,0,0.05)" strokeWidth="1" />
            <text x={padL - 8} y={y(v) + 3} fill="rgba(0,0,0,0.3)" fontSize="9.5" textAnchor="end" fontFamily={mono}>${Math.round(v)}</text>
          </g>
        ))}
        {data.map((d, i) => (i % step === 0) && (
          <text key={i} x={x(i)} y={h - 6} fill="rgba(0,0,0,0.25)" fontSize="9.5" textAnchor="middle">{d.date.slice(5)}</text>
        ))}
        <polygon points={areaPts} fill="url(#eqFillPreview)" />
        <polyline points={linePts} fill="none" stroke={col} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={x(data.length - 1)} cy={y(data[data.length - 1].cum)} r="4" fill={col} style={{ filter: `drop-shadow(0 0 6px ${col})` }} />
        {hov != null && (
          <>
            <line x1={x(hov)} x2={x(hov)} y1={padT} y2={h - padB} stroke="rgba(0,0,0,0.18)" strokeWidth="1" strokeDasharray="3,3" />
            <circle cx={x(hov)} cy={y(data[hov].cum)} r="5" fill="#fff" stroke={col} strokeWidth="2.2" />
          </>
        )}
      </svg>
      {hov != null && (
        <div style={{
          position: "absolute", top: 6, left: `${(x(hov) / w) * 100}%`, transform: hov > data.length / 2 ? "translateX(-105%)" : "translateX(6%)",
          background: "rgba(10,7,0,0.95)", border: `1px solid ${col}40`, borderRadius: 10, padding: "8px 12px", pointerEvents: "none",
        }}>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>{data[hov].date}</p>
          <p style={{ fontSize: 15, fontWeight: 900, color: col, fontFamily: mono }}>{data[hov].cum >= 0 ? "+" : ""}${data[hov].cum.toFixed(0)}</p>
        </div>
      )}
    </div>
  );
}

/* ── Radar (skill profile) with click detail ── */
function RadarChart({ axes, size = 240 }) {
  const [sel, setSel] = useState(null);
  const [hov, setHov] = useState(null);
  const cx = size / 2, cy = size / 2, r = size / 2 - 46, n = axes.length;
  const angle = i => (Math.PI * 2 * i) / n - Math.PI / 2;
  const pt = (i, rad) => [cx + rad * Math.cos(angle(i)), cy + rad * Math.sin(angle(i))];
  const dataPts = axes.map((ax, i) => pt(i, r * (ax.value / 100)));
  const col = v => v >= 70 ? GREEN : v >= 40 ? GOLD_LIGHT : RED;
  const active = sel != null ? sel : hov;
  return (
    <div style={{ position: "relative", width: "100%", maxWidth: size, aspectRatio: "1", margin: "0 auto" }}>
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" style={{ overflow: "visible", display: "block" }}>
        {[20, 40, 60, 80, 100].map(lvl => (
          <polygon key={lvl} points={axes.map((_, i) => pt(i, r * lvl / 100).join(",")).join(" ")}
            fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth="1" strokeDasharray={lvl < 100 ? "3,4" : "none"} />
        ))}
        {axes.map((_, i) => { const [x, y] = pt(i, r); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(0,0,0,0.06)" strokeWidth="1" />; })}
        <polygon points={dataPts.map(p => p.join(",")).join(" ")} fill="rgba(0,122,255,0.16)" stroke={GOLD} strokeWidth="2.2"
          strokeLinejoin="round" style={{ filter: "drop-shadow(0 0 10px rgba(0,122,255,.35))" }} />
        {dataPts.map((p, i) => {
          const isActive = active === i, c = col(axes[i].value);
          return (
            <g key={i} onClick={() => setSel(sel === i ? null : i)} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} style={{ cursor: "pointer" }}>
              {isActive && <circle cx={p[0]} cy={p[1]} r="13" fill={`${c}18`} stroke={`${c}45`} />}
              <circle cx={p[0]} cy={p[1]} r={isActive ? 6.5 : 4} fill={c} style={{ filter: `drop-shadow(0 0 ${isActive ? 9 : 4}px ${c})`, transition: "r .15s" }} />
            </g>
          );
        })}
        {axes.map((ax, i) => {
          const [x, y] = pt(i, r + 26), c = col(ax.value), isActive = active === i;
          return (
            <g key={"l" + i}>
              <text x={x} y={y} fill={isActive ? "#1D1D1F" : "rgba(0,0,0,0.55)"} fontSize={isActive ? 11 : 10} fontWeight="700" textAnchor="middle">{ax.label}</text>
              <text x={x} y={y + 14} fill={c} fontSize="11" fontWeight="900" textAnchor="middle">{Math.round(ax.value)}%</text>
            </g>
          );
        })}
      </svg>
      {active != null && axes[active]?.tip && (
        <div style={{
          position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "72%", maxWidth: 190,
          background: "rgba(8,5,0,0.97)", border: `1px solid ${col(axes[active].value)}45`, borderRadius: 12,
          padding: "12px 14px", textAlign: "center", pointerEvents: "none", zIndex: 5,
          boxShadow: `0 12px 30px rgba(0,0,0,0.5), 0 0 20px ${col(axes[active].value)}20`,
        }}>
          <p style={{ fontSize: 10, color: "rgba(0,0,0,0.4)", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em" }}>{axes[active].label}</p>
          <p style={{ fontSize: 20, fontWeight: 900, color: col(axes[active].value), fontFamily: mono, margin: "3px 0" }}>{Math.round(axes[active].value)}%</p>
          <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.65)", lineHeight: 1.45 }}>{axes[active].tip}</p>
        </div>
      )}
    </div>
  );
}

/* ── Win/Loss economics: consolidated, single chart replacing 3 separate bar pairs ── */
function EconomicsChart({ s }) {
  const rows = [
    { label: "متوسط الصفقة", win: s.avgWin, loss: s.avgLoss },
    { label: "أكبر صفقة", win: s.largestWin, loss: Math.abs(s.largestLoss) },
  ];
  const max = Math.max(...rows.flatMap(r => [r.win, r.loss]), 1);
  return (
    <div>
      <div style={{ display: "flex", gap: 22, marginBottom: 18 }}>
        {rows.map(r => (
          <div key={r.label} style={{ flex: 1 }}>
            <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)", fontWeight: 700, marginBottom: 8 }}>{r.label}</p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 76 }}>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: GREEN, fontFamily: mono }}>+${r.win.toFixed(0)}</span>
                <div style={{ width: "100%", height: Math.max(5, (r.win / max) * 54), background: `linear-gradient(180deg,${GREEN},${GREEN}80)`, borderRadius: 6, boxShadow: `0 0 12px ${GREEN}40` }} />
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: RED, fontFamily: mono }}>-${r.loss.toFixed(0)}</span>
                <div style={{ width: "100%", height: Math.max(5, (r.loss / max) * 54), background: `linear-gradient(180deg,${RED},${RED}80)`, borderRadius: 6, boxShadow: `0 0 12px ${RED}40` }} />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, borderTop: "1px solid rgba(0,0,0,0.06)", paddingTop: 14 }}>
        {[
          { l: "Profit Factor", v: s.profitFactor.toFixed(2), c: s.profitFactor >= 1.5 ? GREEN : s.profitFactor >= 1 ? AMBER : RED },
          { l: "متوسط RR", v: s.avgRR.toFixed(1) + ":1", c: GOLD_LIGHT },
          { l: "نسبة ربح/خسارة", v: (s.avgLoss ? (s.avgWin / s.avgLoss).toFixed(2) : "—"), c: AMBER },
        ].map(x => (
          <div key={x.l} style={{ flex: 1, textAlign: "center", background: "rgba(0,0,0,0.02)", borderRadius: 10, padding: "8px 4px" }}>
            <p style={{ fontSize: 15, fontWeight: 900, color: x.c, fontFamily: mono }}>{x.v}</p>
            <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", fontWeight: 700, marginTop: 2 }}>{x.l}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── R-multiple distribution — glowing segmented bar ── */
function RMultipleBar({ r }) {
  const total = (r.r3 + r.r2 + r.r1 + r.rNeg) || 1;
  const segs = [
    { l: "3R+", v: r.r3, c: GREEN }, { l: "2R–3R", v: r.r2, c: GOLD_LIGHT },
    { l: "1R–2R", v: r.r1, c: GOLD_LIGHT }, { l: "خسارة", v: r.rNeg, c: RED },
  ];
  const [hov, setHov] = useState(null);
  return (
    <div>
      <div style={{ display: "flex", height: 20, borderRadius: 10, overflow: "hidden", marginBottom: 12, gap: 2 }}>
        {segs.map((s, i) => s.v > 0 && (
          <div key={s.l} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}
            style={{
              width: `${Math.max(3, (s.v / total) * 100)}%`, background: s.c, cursor: "pointer",
              boxShadow: hov === i ? `0 0 14px ${s.c}` : "none", transition: "box-shadow .15s", borderRadius: 4,
            }} />
        ))}
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        {segs.map((s, i) => (
          <div key={s.l} style={{ display: "flex", alignItems: "center", gap: 6, opacity: hov == null || hov === i ? 1 : 0.4, transition: "opacity .15s" }}>
            <span style={{ width: 8, height: 8, borderRadius: 3, background: s.c }} />
            <span style={{ fontSize: 11, color: "rgba(0,0,0,0.6)" }}>{s.l}</span>
            <span style={{ fontSize: 12, fontWeight: 800, color: "#1D1D1F", fontFamily: mono }}>{s.v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Performance explorer: toggled Symbol / Setup donut + ranked list (single interactive component) ── */
function PerformanceExplorer({ symbolStats, setupStats }) {
  const [mode, setMode] = useState("symbol");
  const [hov, setHov] = useState(null);
  const rows = mode === "symbol" ? symbolStats : setupStats;
  const palette = [GOLD, PURPLE, "#007AFF", GREEN, AMBER, RED];
  const total = rows.reduce((s, r) => s + r.count, 0) || 1;
  const size = 138, r0 = size / 2 - 9, cx = size / 2, cy = size / 2;
  let cum = -90;
  const toXY = a => { const rad = a * Math.PI / 180; return [cx + r0 * Math.cos(rad), cy + r0 * Math.sin(rad)]; };
  const arcs = rows.map((row, i) => {
    const pct = row.count / total, start = cum, end = cum + pct * 360; cum = end;
    const large = end - start > 180 ? 1 : 0;
    const [x1, y1] = toXY(start), [x2, y2] = toXY(end);
    return { d: `M ${cx},${cy} L ${x1},${y1} A ${r0},${r0} 0 ${large} 1 ${x2},${y2} Z`, color: palette[i % palette.length] };
  });
  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
        {[["symbol", "حسب الرمز"], ["setup", "حسب الإعداد"]].map(([k, l]) => (
          <button key={k} onClick={() => setMode(k)} style={{
            padding: "6px 14px", borderRadius: 9, cursor: "pointer", fontFamily: font,
            fontSize: 12, fontWeight: 700, transition: "all .15s",
            background: mode === k ? "linear-gradient(135deg,rgba(0,122,255,0.28),rgba(0,122,255,0.14))" : "rgba(0,0,0,0.04)",
            color: mode === k ? GOLD_LIGHT : "rgba(0,0,0,0.4)",
            border: mode === k ? "1px solid rgba(0,122,255,0.4)" : "1px solid transparent",
          }}>{l}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
        <svg width={size} height={size} style={{ flexShrink: 0 }}>
          {arcs.map((a, i) => (
            <path key={i} d={a.d} fill={a.color} stroke="#fff" strokeWidth="2.5"
              opacity={hov == null || hov === i ? 1 : 0.35}
              style={{ transition: "opacity .15s, filter .15s", filter: hov === i ? `drop-shadow(0 0 6px ${a.color})` : "none", cursor: "pointer" }}
              onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} />
          ))}
          <circle cx={cx} cy={cy} r={r0 * 0.56} fill="#fff" />
        </svg>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          {rows.slice(0, 5).map((row, i) => (
            <div key={row.key} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}
              style={{ display: "flex", alignItems: "center", gap: 8, opacity: hov == null || hov === i ? 1 : 0.4, transition: "opacity .15s", cursor: "pointer" }}>
              <span style={{ width: 8, height: 8, borderRadius: 3, background: palette[i % palette.length], flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: "rgba(0,0,0,0.75)", fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.key}</span>
              <span style={{ fontSize: 11, color: row.wr >= 55 ? GREEN : row.wr >= 40 ? AMBER : RED, fontWeight: 700, fontFamily: mono }}>{row.wr}%</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: row.pnl >= 0 ? GREEN : RED, fontFamily: mono, minWidth: 54, textAlign: "left" }}>{row.pnl >= 0 ? "+" : ""}${row.pnl.toFixed(0)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Session × Day heatmap — replaces two redundant bar-chart panels ── */
function SessionDayHeatmap({ matrix, DOW, sessions }) {
  const [hov, setHov] = useState(null);
  const all = matrix.flat();
  const maxAbs = Math.max(...all.map(c => Math.abs(c.pnl)), 1);
  const cellCol = pnl => {
    if (pnl === 0) return "rgba(0,0,0,0.03)";
    const t = Math.min(1, Math.abs(pnl) / maxAbs);
    return pnl > 0 ? `rgba(16,185,129,${0.12 + t * 0.55})` : `rgba(239,68,68,${0.12 + t * 0.55})`;
  };
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: `76px repeat(${DOW.length},1fr)`, gap: 4 }}>
        <div />
        {DOW.map(d => <div key={d} style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)", textAlign: "center", fontWeight: 700 }}>{d}</div>)}
        {matrix.map((row, ri) => (
          <React.Fragment key={sessions[ri]}>
            <div style={{ fontSize: 10.5, color: "rgba(0,0,0,0.55)", fontWeight: 700, display: "flex", alignItems: "center" }}>{sessions[ri]}</div>
            {row.map((cell, ci) => {
              const key = ri * 100 + ci, isHov = hov === key;
              return (
                <div key={ci} onMouseEnter={() => setHov(key)} onMouseLeave={() => setHov(null)} style={{
                  aspectRatio: "1", borderRadius: 7, background: cellCol(cell.pnl), cursor: cell.count ? "pointer" : "default",
                  display: "flex", alignItems: "center", justifyContent: "center", position: "relative",
                  transform: isHov ? "scale(1.12)" : "scale(1)", transition: "transform .12s", zIndex: isHov ? 2 : 1,
                  boxShadow: isHov && cell.count ? `0 0 10px ${cell.pnl >= 0 ? GREEN : RED}70` : "none",
                }}>
                  {cell.count > 0 && <span style={{ fontSize: 8.5, color: "rgba(0,0,0,0.7)", fontWeight: 700 }}>{cell.count}</span>}
                  {isHov && cell.count > 0 && (
                    <div style={{
                      position: "absolute", bottom: "115%", left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap",
                      background: "rgba(10,7,0,0.96)", border: `1px solid ${cell.pnl >= 0 ? GREEN : RED}40`, borderRadius: 8,
                      padding: "5px 9px", zIndex: 10, pointerEvents: "none",
                    }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: cell.pnl >= 0 ? GREEN : RED, fontFamily: mono }}>{cell.pnl >= 0 ? "+" : ""}${cell.pnl.toFixed(0)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <p style={{ fontSize: 10, color: "rgba(0,0,0,0.3)", marginTop: 12 }}>الأخضر = ربح صافٍ، الأحمر = خسارة صافية — الرقم داخل الخلية هو عدد الصفقات</p>
    </div>
  );
}

/* ── Long vs Short — mirrored bar comparison (gold vs teal) ── */
const LONG_COL = GOLD, SHORT_COL = "#007AFF";
function LongShortSplit({ ls }) {
  const max = Math.max(Math.abs(ls.long.pnl), Math.abs(ls.short.pnl), 1);
  const rows = [
    { label: "شراء (Long)", d: ls.long, col: LONG_COL, arrow: "▲" },
    { label: "بيع (Short)", d: ls.short, col: SHORT_COL, arrow: "▼" },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {rows.map(r => (
        <div key={r.label}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: r.col }}>{r.arrow} {r.label}</span>
            <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
              <span style={{ fontSize: 11, color: "rgba(0,0,0,0.4)" }}>{r.d.count} صفقة · WR {r.d.wr}%</span>
              <span style={{ fontSize: 13, fontWeight: 800, color: r.d.pnl >= 0 ? GREEN : RED, fontFamily: mono }}>{r.d.pnl >= 0 ? "+" : ""}${r.d.pnl.toFixed(0)}</span>
            </div>
          </div>
          <div style={{ height: 10, background: "rgba(0,0,0,0.04)", borderRadius: 5, overflow: "hidden" }}>
            <div style={{
              height: "100%", width: `${Math.max(3, (Math.abs(r.d.pnl) / max) * 100)}%`, borderRadius: 5,
              background: `linear-gradient(90deg,${r.col}80,${r.col})`, boxShadow: `0 0 10px ${r.col}50`,
            }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── Grade distribution donut ── */
const GRADE_COL = { "A+": GREEN, "A": GREEN, "B+": AMBER, "B": AMBER, "C": GOLD, "D": RED, "F": RED };
function GradeDonut({ gradeMap }) {
  const [hov, setHov] = useState(null);
  const entries = Object.entries(gradeMap).sort((a, b) => (GRADE_COL[b[0]] ? 0 : 1) - 0);
  const order = ["A+", "A", "B+", "B", "C", "D", "F"];
  entries.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  const total = entries.reduce((s, [, n]) => s + n, 0) || 1;
  const size = 128, r0 = size / 2 - 8, cx = size / 2, cy = size / 2;
  let cum = -90;
  const toXY = a => { const rad = a * Math.PI / 180; return [cx + r0 * Math.cos(rad), cy + r0 * Math.sin(rad)]; };
  const arcs = entries.map(([g, n]) => {
    const pct = n / total, start = cum, end = cum + pct * 360; cum = end;
    const large = end - start > 180 ? 1 : 0;
    const [x1, y1] = toXY(start), [x2, y2] = toXY(end);
    return { g, n, d: `M ${cx},${cy} L ${x1},${y1} A ${r0},${r0} 0 ${large} 1 ${x2},${y2} Z`, color: GRADE_COL[g] || "#888" };
  });
  return (
    <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
      <svg width={size} height={size} style={{ flexShrink: 0 }}>
        {arcs.map((a, i) => (
          <path key={a.g} d={a.d} fill={a.color} stroke="#fff" strokeWidth="2.5"
            opacity={hov == null || hov === i ? 1 : 0.3}
            style={{ transition: "opacity .15s, filter .15s", filter: hov === i ? `drop-shadow(0 0 7px ${a.color})` : "none", cursor: "pointer" }}
            onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} />
        ))}
        <circle cx={cx} cy={cy} r={r0 * 0.56} fill="#fff" />
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
        {arcs.map((a, i) => (
          <div key={a.g} onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)}
            style={{ display: "flex", alignItems: "center", gap: 8, opacity: hov == null || hov === i ? 1 : 0.4, transition: "opacity .15s", cursor: "pointer" }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: a.color, boxShadow: `0 0 6px ${a.color}90` }} />
            <span style={{ fontSize: 12, fontWeight: 800, color: a.color, minWidth: 22 }}>{a.g}</span>
            <span style={{ fontSize: 11.5, color: "rgba(0,0,0,0.55)", flex: 1 }}>{a.n} صفقة</span>
            <span style={{ fontSize: 11, color: "rgba(0,0,0,0.35)", fontFamily: mono }}>{Math.round((a.n / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Consistency gauge — first half vs second half win-rate, dual semi-arc ── */
const PURPLE = "#BF5AF2";
function ConsistencyGauge({ wrFirst, wrSecond }) {
  const size = 220, h = 128, r = 84, cx = size / 2, cy = h - 6;
  const arcFor = pct => {
    const a0 = 180, a1 = 180 - Math.min(1, pct / 100) * 180;
    const toXY = a => { const rad = a * Math.PI / 180; return [cx + r * Math.cos(rad), cy - r * Math.sin(rad)]; };
    const [x0, y0] = toXY(a0), [x1, y1] = toXY(a1);
    const large = (a0 - a1) > 180 ? 1 : 0;
    return `M ${x0},${y0} A ${r},${r} 0 ${large} 1 ${x1},${y1}`;
  };
  const trackEnd = (() => { const rad = 0; return [cx + r, cy]; })();
  const delta = wrSecond - wrFirst;
  const improving = delta >= 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <svg width={size} height={h + 6} viewBox={`0 0 ${size} ${h + 6}`}>
        <path d={`M ${cx - r},${cy} A ${r},${r} 0 0 1 ${trackEnd[0]},${trackEnd[1]}`} stroke="rgba(0,0,0,0.06)" strokeWidth="14" fill="none" strokeLinecap="round" />
        <path d={arcFor(wrFirst)} stroke={PURPLE} strokeWidth="14" fill="none" strokeLinecap="round" opacity="0.55" />
        <path d={arcFor(wrSecond)} stroke={GOLD_LIGHT} strokeWidth="8" fill="none" strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 7px ${GOLD_LIGHT}90)` }} />
      </svg>
      <div style={{ display: "flex", gap: 22, marginTop: -6 }}>
        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: 18, fontWeight: 900, color: PURPLE, fontFamily: mono }}>{wrFirst}%</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)", fontWeight: 700 }}>النصف الأول</p>
        </div>
        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: 18, fontWeight: 900, color: GOLD_LIGHT, fontFamily: mono }}>{wrSecond}%</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)", fontWeight: 700 }}>النصف الثاني</p>
        </div>
      </div>
      <p style={{ fontSize: 11, color: improving ? GREEN : RED, fontWeight: 700, marginTop: 8 }}>
        {improving ? "▲" : "▼"} {Math.abs(delta)}% {improving ? "تحسّن في النصف الثاني" : "تراجع في النصف الثاني"}
      </p>
    </div>
  );
}

/* ── Weekly trend chart — reusable line for discipline % / SL-protection % ── */
function WeeklyTrendChart({ rows, color, unit = "%", threshold }) {
  if (rows.length < 2) return <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 20 }}>بيانات غير كافية</p>;
  const w = 100, h = 74, padT = 8, padB = 4;
  const mx = 100;
  const x = i => (i / (rows.length - 1)) * w;
  const y = v => padT + (1 - v / mx) * (h - padT - padB);
  const pts = rows.map((r, i) => `${x(i)},${y(r.pct)}`).join(" ");
  const [hov, setHov] = useState(null);
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ overflow: "visible", cursor: "crosshair" }}
        onMouseMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * w;
          setHov(Math.max(0, Math.min(rows.length - 1, Math.round((px / w) * (rows.length - 1)))));
        }}
        onMouseLeave={() => setHov(null)}>
        {threshold != null && <line x1="0" x2={w} y1={y(threshold)} y2={y(threshold)} stroke="rgba(0,0,0,0.15)" strokeWidth="0.6" strokeDasharray="2,2" vectorEffect="non-scaling-stroke" />}
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          style={{ filter: `drop-shadow(0 0 4px ${color}80)` }} />
        {rows.map((r, i) => (
          <circle key={i} cx={x(i)} cy={y(r.pct)} r={hov === i ? 2.6 : 1.6} fill={color} vectorEffect="non-scaling-stroke"
            style={{ filter: hov === i ? `drop-shadow(0 0 5px ${color})` : "none" }} />
        ))}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
        <span style={{ fontSize: 9.5, color: "rgba(0,0,0,0.3)" }}>أسبوع 1</span>
        {hov != null ? (
          <span style={{ fontSize: 11.5, fontWeight: 800, color, fontFamily: mono }}>أسبوع {rows[hov].week} · {rows[hov].pct}{unit}</span>
        ) : (
          <span style={{ fontSize: 11.5, fontWeight: 800, color, fontFamily: mono }}>الحالي {rows[rows.length - 1].pct}{unit}</span>
        )}
        <span style={{ fontSize: 9.5, color: "rgba(0,0,0,0.3)" }}>أسبوع {rows[rows.length - 1].week}</span>
      </div>
    </div>
  );
}

/* ── Trade size (lot) over time — bars + average line ── */
function TradeSizeChart({ lotSeries, avgLot }) {
  const [hov, setHov] = useState(null);
  const w = 100, h = 68, max = Math.max(...lotSeries.map(l => l.lot), avgLot) * 1.15;
  const bw = w / lotSeries.length;
  const avgY = h - (avgLot / max) * h;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ overflow: "visible" }}>
        {lotSeries.map((l, i) => {
          const barH = (l.lot / max) * h, isHov = hov === i;
          const col = l.lot > avgLot * 1.4 ? AMBER : GOLD;
          return (
            <rect key={i} x={i * bw + bw * 0.15} y={h - barH} width={bw * 0.7} height={barH} rx={bw * 0.15}
              fill={col} opacity={isHov ? 1 : 0.75}
              style={{ filter: isHov ? `drop-shadow(0 0 4px ${col})` : "none", cursor: "pointer" }}
              onMouseEnter={() => setHov(i)} onMouseLeave={() => setHov(null)} />
          );
        })}
        <line x1="0" x2={w} y1={avgY} y2={avgY} stroke={GOLD_LIGHT} strokeWidth="0.6" strokeDasharray="2,2" vectorEffect="non-scaling-stroke" opacity="0.8" />
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, alignItems: "center" }}>
        <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.35)" }}>متوسط الحجم <b style={{ color: GOLD_LIGHT, fontFamily: mono }}>{avgLot.toFixed(2)}</b></span>
        {hov != null && <span style={{ fontSize: 11.5, fontWeight: 800, color: AMBER, fontFamily: mono }}>{lotSeries[hov].date} · {lotSeries[hov].lot.toFixed(2)} لوت</span>}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   FLAGSHIP DIFFERENTIATOR COMPONENTS
   ══════════════════════════════════════════════════════════ */

/* ── 1. Trader DNA archetype ── */
function computeArchetype(s) {
  const noSLRate = s.noSL / s.count;
  if (noSLRate > 0.15 || s.mistakeRate > 30 || s.lossStreak >= 5)
    return { icon: <Icon name="dice" size={30} color={RED} />, title: "المقامر المندفع", color: RED, desc: "دخول متكرر بدون حماية كافية وأخطاء تنفيذ متتالية. الأولوية القصوى: تثبيت وقف الخسارة كقاعدة غير قابلة للتفاوض قبل أي تطوير آخر." };
  if (s.wr >= 55 && s.avgRR >= 1.8 && s.mistakeRate < 15)
    return { icon: <Icon name="target" size={30} color={GREEN} />, title: "القناص المنضبط", color: GREEN, desc: "انتقاء دقيق للصفقات مع نسبة مخاطرة إلى عائد قوية والتزام عالٍ بالخطة. التحدي القادم: الحفاظ على هذا الاتساق مع زيادة حجم رأس المال." };
  if (s.avgRR < 1.2 && s.wr >= 50)
    return { icon: <Icon name="compass" size={30} color={AMBER} />, title: "الصياد المتردد", color: AMBER, desc: "نسبة فوز جيدة لكن الأهداف الربحية متحفظة جداً. توسيع نقطة الخروج قليلاً قد يضاعف العائد دون تغيير جوهري بالخطة." };
  if (s.maxDrawdownPct < 15 && s.mistakeRate < 15)
    return { icon: <Icon name="moon" size={30} color={GOLD_LIGHT} />, title: "الثعلب الهادئ", color: GOLD_LIGHT, desc: "استقرار ملحوظ وتراجعات محدودة — سلوك دفاعي ناضج. يمكن استكشاف زيادة تدريجية ومحسوبة في الحجم." };
  return { icon: <Icon name="zap" size={30} color={PURPLE} />, title: "المحارب المتذبذب", color: PURPLE, desc: "أداء متغيّر بين فترات قوة وفترات ضعف واضحة. يحتاج تحديد الظروف التي ينجح فيها فعلاً والالتزام بها حصراً." };
}

function ArchetypeBadge({ arch }) {
  return (
    <div style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ position: "relative", width: 96, height: 96, flexShrink: 0 }}>
        {[0, 1].map(i => (
          <div key={i} style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `1.5px solid ${arch.color}`, animation: `ringPulse 2.6s ease-out ${i * 1.3}s infinite` }} />
        ))}
        <div style={{
          width: 96, height: 96, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 42,
          background: `radial-gradient(circle,${arch.color}35,${arch.color}05 70%)`, border: `1px solid ${arch.color}70`,
          boxShadow: `0 0 26px ${arch.color}60`, position: "relative",
        }}>{arch.icon}</div>
      </div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <p style={{ fontSize: 9.5, color: arch.color, fontWeight: 800, letterSpacing: ".14em" }}>TRADER DNA</p>
        <p style={{ fontSize: 20, fontWeight: 900, color: "#1D1D1F", margin: "5px 0 7px" }}>{arch.title}</p>
        <p style={{ fontSize: 12.5, color: "rgba(0,0,0,0.62)", lineHeight: 1.65 }}>{arch.desc}</p>
      </div>
    </div>
  );
}

/* ── 2. Peer percentile ranking ── */
function generatePeerCohort(n = 42) {
  let seed = 777;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  return Array.from({ length: n }, () => ({ wr: 28 + rnd() * 48, pf: 0.55 + rnd() * 2.3, discipline: 28 + rnd() * 62 }));
}
function percentileOf(value, arr) { return Math.round((arr.filter(v => v <= value).length / arr.length) * 100); }

function PeerPercentile({ s }) {
  const peers = useMemo(() => generatePeerCohort(), []);
  const disciplineNow = s.weeklyDiscipline.length ? s.weeklyDiscipline[s.weeklyDiscipline.length - 1].pct : 50;
  const metrics = [
    { label: "نسبة الفوز", value: s.wr, arr: peers.map(p => p.wr), color: GREEN },
    { label: "Profit Factor", value: s.profitFactor, arr: peers.map(p => p.pf), color: GOLD_LIGHT },
    { label: "الانضباط الحالي", value: disciplineNow, arr: peers.map(p => p.discipline), color: PURPLE },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {metrics.map(m => {
        const pct = percentileOf(m.value, m.arr);
        return (
          <div key={m.label}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7 }}>
              <span style={{ fontSize: 12, color: "rgba(0,0,0,0.65)", fontWeight: 600 }}>{m.label}</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: m.color, fontFamily: mono }}>أفضل من {pct}٪ من المتداولين</span>
            </div>
            <div style={{ height: 10, borderRadius: 5, background: "rgba(0,0,0,0.05)", position: "relative" }}>
              <div style={{ position: "absolute", inset: 0, borderRadius: 5, width: `${pct}%`, background: `linear-gradient(90deg,${m.color}55,${m.color})`, boxShadow: `0 0 12px ${m.color}70` }} />
              <div style={{ position: "absolute", top: -4, left: `${pct}%`, transform: "translateX(-50%)", width: 2.5, height: 18, background: "#fff", borderRadius: 2, boxShadow: "0 1px 3px rgba(0,0,0,0.3)" }} />
            </div>
          </div>
        );
      })}
      <p style={{ fontSize: 10, color: "rgba(0,0,0,0.28)" }}>مقارنة مع عيّنة من {peers.length} متداول على المنصة (بيانات تجريبية للمعاينة)</p>
    </div>
  );
}

/* ── 3. Risk pulse — organic composite indicator ── */
function RiskPulseCard({ s }) {
  const [open, setOpen] = useState(false);
  const idx = Math.round(Math.min(100, Math.max(0,
    s.maxDrawdownPct * 0.4 + (s.noSL / s.count * 100) * 0.3 + (Math.min(s.lossStreak, 8) / 8 * 100) * 0.3
  )));
  const color = idx >= 60 ? RED : idx >= 35 ? AMBER : GREEN;
  const label = idx >= 60 ? "مرتفع" : idx >= 35 ? "متوسط" : "منخفض";
  const factors = [
    { l: "أقصى تراجع", v: s.maxDrawdownPct + "%" },
    { l: "صفقات بدون SL", v: Math.round(s.noSL / s.count * 100) + "%" },
    { l: "أطول سلسلة خسارة", v: s.lossStreak + " صفقات" },
  ];
  const ecgPath = "M0,20 L14,20 L20,4 L27,34 L33,20 L48,20 L54,10 L60,20 L100,20";
  return (
    <div>
      <div onClick={() => setOpen(o => !o)} style={{ display: "flex", alignItems: "center", gap: 18, cursor: "pointer" }}>
        <div style={{ position: "relative", width: 82, height: 82, flexShrink: 0 }}>
          <div style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `2px solid ${color}`, animation: "ringPulse 2s ease-out infinite" }} />
          <div style={{
            width: 82, height: 82, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
            background: `radial-gradient(circle,${color}30,${color}05 70%)`, border: `1px solid ${color}70`, boxShadow: `0 0 22px ${color}55`,
          }}>
            <span style={{ fontSize: 24, fontWeight: 900, color, fontFamily: mono }}>{idx}</span>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 13.5, fontWeight: 800, color }}>مستوى مخاطرة {label}</p>
          <svg viewBox="0 0 100 40" width="100%" height="30" preserveAspectRatio="none" style={{ marginTop: 6 }}>
            <path d={ecgPath} fill="none" stroke={color} strokeWidth="2" strokeDasharray="10,4" style={{ animation: "dashFlow 1.4s linear infinite", filter: `drop-shadow(0 0 3px ${color})` }} vectorEffect="non-scaling-stroke" />
          </svg>
          <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.35)", marginTop: 2 }}>اضغط لعرض العوامل المساهمة</p>
        </div>
      </div>
      {open && (
        <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
          {factors.map(f => (
            <div key={f.l} style={{ flex: "1 1 110px", background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "9px 10px", textAlign: "center" }}>
              <p style={{ fontSize: 14, fontWeight: 800, color, fontFamily: mono }}>{f.v}</p>
              <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", marginTop: 3 }}>{f.l}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


/* ── Annotated equity story ── */
function EquityStoryChart({ data, h = 200 }) {
  const [active, setActive] = useState(null);
  const w = 780, padL = 50, padR = 14, padT = 34, padB = 26;
  const vals = data.map(d => d.cum);
  const mn = Math.min(0, ...vals), mx = Math.max(0, ...vals), rng = mx - mn || 1;
  const x = i => padL + (i / (data.length - 1)) * (w - padL - padR);
  const y = v => padT + (1 - (v - mn) / rng) * (h - padT - padB);
  const col = vals[vals.length - 1] >= 0 ? GREEN : RED;
  const linePts = data.map((d, i) => `${x(i)},${y(d.cum)}`).join(" ");
  const troughIdx = vals.indexOf(Math.min(...vals));
  const peakIdx = vals.indexOf(Math.max(...vals));
  const lastIdx = data.length - 1;
  const raw = [
    { idx: peakIdx, label: "أعلى قمة", color: GREEN },
    { idx: troughIdx, label: "أعمق تراجع", color: RED },
    { idx: lastIdx, label: "الوضع الحالي", color: GOLD_LIGHT },
  ];
  const pins = raw.filter((p, i) => raw.findIndex(q => q.idx === p.idx) === i);
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} style={{ overflow: "visible" }}>
        <polyline points={linePts} fill="none" stroke={col} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ filter: `drop-shadow(0 0 5px ${col}70)` }} />
        {pins.map((p, i) => {
          const px = x(p.idx), py = y(data[p.idx].cum), isActive = active === i;
          return (
            <g key={i} onClick={() => setActive(active === i ? null : i)} style={{ cursor: "pointer" }}>
              <line x1={px} x2={px} y1={py} y2={py - 20} stroke={p.color} strokeWidth="1.2" opacity={isActive ? 0.9 : 0.45} />
              <circle cx={px} cy={py - 22} r={isActive ? 5.5 : 4} fill="none" stroke={p.color} strokeWidth="2" style={{ filter: `drop-shadow(0 0 ${isActive ? 8 : 4}px ${p.color})`, transition: "r .15s" }} />
              <circle cx={px} cy={py} r={isActive ? 6.5 : 5} fill={p.color} style={{ filter: `drop-shadow(0 0 ${isActive ? 9 : 5}px ${p.color})`, transition: "r .15s" }} />
            </g>
          );
        })}
      </svg>
      {active != null && (
        <div style={{
          position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", background: "rgba(8,5,0,0.97)",
          border: `1px solid ${pins[active].color}45`, borderRadius: 10, padding: "8px 16px", pointerEvents: "none",
          boxShadow: `0 10px 26px rgba(0,0,0,0.5), 0 0 16px ${pins[active].color}25`,
        }}>
          <p style={{ fontSize: 10, fontWeight: 800, color: pins[active].color }}>{pins[active].label}</p>
          <p style={{ fontSize: 14, fontWeight: 900, color: pins[active].color, fontFamily: mono }}>
            {data[pins[active].idx].cum >= 0 ? "+" : ""}${data[pins[active].idx].cum.toFixed(0)} · {data[pins[active].idx].date}
          </p>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   ADVANCED DECISION & PROTECTION TOOLS
   ══════════════════════════════════════════════════════════ */

/* ── 1. Certification verdict engine ── */
function computeVerdict(s) {
  const rules = [
    { label: "أقصى تراجع كلي ≤ 20%", pass: s.maxDrawdownPct <= 20, critical: true, detail: `القيمة الحالية: ${s.maxDrawdownPct}%` },
    { label: "Profit Factor ≥ 1.0", pass: s.profitFactor >= 1, critical: true, detail: `القيمة الحالية: ${s.profitFactor.toFixed(2)}` },
    { label: "صفقات بدون وقف خسارة ≤ 10%", pass: (s.noSL / s.count) <= 0.1, critical: true, detail: `النسبة الحالية: ${Math.round(s.noSL / s.count * 100)}%` },
    { label: "نسبة الفوز ≥ 40%", pass: s.wr >= 40, critical: false, detail: `القيمة الحالية: ${s.wr}%` },
    { label: "عدد الصفقات كافٍ للتقييم (≥ 30)", pass: s.count >= 30, critical: false, detail: `العدد الحالي: ${s.count}` },
    { label: "أطول سلسلة خسارة ≤ 5", pass: s.lossStreak <= 5, critical: false, detail: `القيمة الحالية: ${s.lossStreak}` },
  ];
  const criticalFail = rules.some(r => r.critical && !r.pass);
  const anyFail = rules.some(r => !r.pass);
  const verdict = criticalFail ? "reject" : anyFail ? "conditional" : "approve";
  return { rules, verdict };
}
const VERDICT_META = {
  approve: { label: "مؤهَّل", icon: <Icon name="check" size={30} color={GREEN} />, color: GREEN },
  conditional: { label: "مؤهَّل بشروط", icon: <Icon name="warning" size={30} color={AMBER} />, color: AMBER },
  reject: { label: "غير مؤهَّل", icon: <Icon name="ban" size={30} color={RED} />, color: RED },
};
function VerdictEngineCard({ s }) {
  const { rules, verdict } = useMemo(() => computeVerdict(s), [s]);
  const meta = VERDICT_META[verdict];
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 20, flexWrap: "wrap" }}>
        <div style={{ position: "relative", width: 88, height: 88, flexShrink: 0 }}>
          <div style={{ position: "absolute", inset: -6, borderRadius: "50%", border: `1px dashed ${meta.color}55` }} />
          {verdict !== "approve" && [0, 1].map(i => (
            <div key={i} style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `1.5px solid ${meta.color}`, animation: `ringPulse 2.4s ease-out ${i * 1.2}s infinite` }} />
          ))}
          <div style={{
            width: 88, height: 88, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34,
            background: `radial-gradient(circle,${meta.color}35,${meta.color}08 70%)`, border: `1.5px solid ${meta.color}80`,
            boxShadow: `0 0 26px ${meta.color}60`,
          }}>{meta.icon}</div>
        </div>
        <div>
          <p style={{ fontSize: 9.5, color: meta.color, fontWeight: 800, letterSpacing: ".14em" }}>القرار النهائي</p>
          <p style={{ fontSize: 22, fontWeight: 900, color: meta.color, margin: "4px 0" }}>{meta.label}</p>
          <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.45)" }}>مبني على {rules.length} قواعد صريحة قابلة للتدقيق</p>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rules.map(r => (
          <div key={r.label} style={{
            display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 10,
            background: r.pass ? "rgba(16,185,129,0.05)" : r.critical ? "rgba(239,68,68,0.08)" : "rgba(245,158,11,0.08)",
            border: `1px solid ${r.pass ? "rgba(16,185,129,0.15)" : r.critical ? "rgba(239,68,68,0.25)" : "rgba(245,158,11,0.25)"}`,
          }}>
            <span style={{ fontSize: 13, color: r.pass ? GREEN : r.critical ? RED : AMBER }}>{r.pass ? <Icon name="check" size={12} color={GREEN} /> : <Icon name="x" size={12} color={r.critical ? RED : AMBER} />}</span>
            <span style={{ fontSize: 12, color: "rgba(0,0,0,0.75)", fontWeight: 600, flex: 1 }}>{r.label}{r.critical && !r.pass && <span style={{ color: RED, fontWeight: 800 }}> · حرج</span>}</span>
            <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.35)", fontFamily: mono }}>{r.detail}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── 2. Trust & anomaly detector ── */
function computeAnomaly(sorted) {
  const pnlCount = {};
  sorted.forEach(t => { const k = Math.round(t.pnl); pnlCount[k] = (pnlCount[k] || 0) + 1; });
  const dupGroups = Object.values(pnlCount).filter(c => c >= 3).length;
  let martingale = 0;
  for (let i = 2; i < sorted.length; i++) {
    if (sorted[i - 1].pnl < 0 && sorted[i - 2].pnl < 0) {
      const lotPrev = parseFloat(sorted[i - 1].lotSize), lotCur = parseFloat(sorted[i].lotSize);
      if (lotCur >= lotPrev * 1.8) martingale++;
    }
  }
  const dayCount = {};
  sorted.forEach(t => { dayCount[t.date] = (dayCount[t.date] || 0) + 1; });
  const burstDays = Object.values(dayCount).filter(c => c >= 3).length;
  const penalty = dupGroups * 8 + martingale * 10 + burstDays * 6;
  const score = Math.max(0, 100 - penalty);
  return { score, dupGroups, martingale, burstDays };
}
function TrustAnomalyCard({ sorted }) {
  const a = useMemo(() => computeAnomaly(sorted), [sorted]);
  const color = a.score >= 80 ? GREEN : a.score >= 50 ? AMBER : RED;
  const label = a.score >= 80 ? "موثوق" : a.score >= 50 ? "يحتاج انتباه" : "مؤشرات مقلقة";
  const flags = [
    { l: "تكرار نتائج مطابقة", v: a.dupGroups, icon: <Icon name="repeat" size={13} color={AMBER} /> },
    { l: "نمط تكبير مارتينغال", v: a.martingale, icon: <Icon name="trendUp" size={13} color={AMBER} /> },
    { l: "أيام تداول مكثّف (فورة)", v: a.burstDays, icon: <Icon name="zap" size={13} color={AMBER} /> },
  ];
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
        <IconFrame icon={<Icon name="shield" size={26} color={color} />} color={color} shape="shield" size={62} alert={a.score < 50} />
        <div>
          <p style={{ fontSize: 24, fontWeight: 900, color, fontFamily: mono }}>{a.score}<span style={{ fontSize: 12, color: "rgba(0,0,0,0.3)" }}> /100</span></p>
          <p style={{ fontSize: 12, fontWeight: 700, color }}>{label}</p>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {flags.map(f => (
          <div key={f.l} style={{ display: "flex", alignItems: "center", gap: 9, opacity: f.v > 0 ? 1 : 0.4 }}>
            <span style={{ fontSize: 13 }}>{f.icon}</span>
            <span style={{ fontSize: 11.5, color: "rgba(0,0,0,0.65)", flex: 1 }}>{f.l}</span>
            <span style={{ fontSize: 12, fontWeight: 800, fontFamily: mono, color: f.v > 0 ? AMBER : "rgba(0,0,0,0.3)" }}>{f.v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── 3. Probabilistic forecast cone ── */
function ForecastCone({ equityCurve, sorted }) {
  const pnls = sorted.map(t => t.pnl);
  const mean = pnls.reduce((a, b) => a + b, 0) / pnls.length;
  const variance = pnls.reduce((a, b) => a + (b - mean) ** 2, 0) / pnls.length;
  const std = Math.sqrt(variance);
  const steps = 25;
  const lastCum = equityCurve[equityCurve.length - 1].cum;
  const proj = Array.from({ length: steps }, (_, i) => {
    const n = i + 1, m = lastCum + mean * n, sd = std * Math.sqrt(n);
    return { mid: m, hi: m + 1.28 * sd, lo: m - 1.28 * sd };
  });
  const w = 780, padL = 50, padR = 14, padT = 14, padB = 26, h = 210;
  const totalLen = equityCurve.length + steps;
  const allVals = [...equityCurve.map(d => d.cum), ...proj.flatMap(p => [p.hi, p.lo])];
  const mn = Math.min(0, ...allVals), mx = Math.max(0, ...allVals), rng = mx - mn || 1;
  const x = i => padL + (i / (totalLen - 1)) * (w - padL - padR);
  const y = v => padT + (1 - (v - mn) / rng) * (h - padT - padB);
  const actualPts = equityCurve.map((d, i) => `${x(i)},${y(d.cum)}`).join(" ");
  const projMidPts = proj.map((p, i) => `${x(equityCurve.length - 1 + i + 1)},${y(p.mid)}`).join(" ");
  const conePts = proj.map((p, i) => `${x(equityCurve.length - 1 + i + 1)},${y(p.hi)}`).join(" ") + " " +
    [...proj].reverse().map((p, i) => `${x(equityCurve.length - 1 + (steps - i))},${y(p.lo)}`).join(" ");
  const startX = x(equityCurve.length - 1), startY = y(equityCurve[equityCurve.length - 1].cum);
  const gridVals = [mn, mn + rng * .25, mn + rng * .5, mn + rng * .75, mx];
  const finalProj = proj[proj.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} style={{ overflow: "visible" }}>
        <defs>
          <linearGradient id="coneFillPreview" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PURPLE} stopOpacity="0.28" />
            <stop offset="100%" stopColor={PURPLE} stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {gridVals.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} stroke="rgba(0,0,0,0.05)" strokeWidth="1" />
            <text x={padL - 8} y={y(v) + 3} fill="rgba(0,0,0,0.3)" fontSize="9.5" textAnchor="end" fontFamily={mono}>${Math.round(v)}</text>
          </g>
        ))}
        <line x1={startX} x2={startX} y1={padT} y2={h - padB} stroke="rgba(0,0,0,0.12)" strokeWidth="1" strokeDasharray="3,3" />
        <polygon points={`${startX},${startY} ${conePts}`} fill="url(#coneFillPreview)" stroke={`${PURPLE}40`} strokeWidth="1" />
        <polyline points={actualPts} fill="none" stroke={GOLD} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <polyline points={`${startX},${startY} ${projMidPts}`} fill="none" stroke={PURPLE} strokeWidth="1.8" strokeDasharray="5,4" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 5px ${PURPLE}80)` }} />
        <circle cx={startX} cy={startY} r="4.5" fill={GOLD} style={{ filter: `drop-shadow(0 0 6px ${GOLD})` }} />
      </svg>
      <div style={{ display: "flex", gap: 16, marginTop: 12, flexWrap: "wrap" }}>
        <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.45)" }}>بعد {steps} صفقة إضافية (ثقة 80%): </span>
        <span style={{ fontSize: 12, fontWeight: 800, color: GREEN, fontFamily: mono }}>حتى ${finalProj.hi.toFixed(0)}</span>
        <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.3)" }}>—</span>
        <span style={{ fontSize: 12, fontWeight: 800, color: RED, fontFamily: mono }}>حتى ${finalProj.lo.toFixed(0)}</span>
      </div>
    </div>
  );
}

/* ── 4. Compliance audit trail ── */
function ComplianceAudit({ sorted }) {
  const events = [];
  sorted.forEach(t => {
    if (!t.sl) events.push({ date: t.date, type: "بدون وقف خسارة", color: RED, detail: `${t.symbol} · ${t.direction === "L" ? "Long" : "Short"}` });
    if (t.mistakes.length) events.push({ date: t.date, type: t.mistakes.join("، "), color: AMBER, detail: t.symbol });
  });
  const recent = events.slice(-8).reverse();
  if (!recent.length) return <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 20 }}>لا توجد مخالفات مسجّلة</p>;
  return (
    <div style={{ display: "flex", flexDirection: "column", maxHeight: 240, overflowY: "auto", paddingRight: 4 }}>
      {recent.map((e, i) => (
        <div key={i} style={{ display: "flex", gap: 12, paddingBottom: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: e.color, boxShadow: `0 0 6px ${e.color}`, flexShrink: 0 }} />
            {i < recent.length - 1 && <span style={{ width: 1.5, flex: 1, background: "rgba(0,0,0,0.08)", marginTop: 3 }} />}
          </div>
          <div style={{ paddingBottom: 4 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: e.color }}>{e.type}</span>
              <span style={{ fontSize: 9.5, color: "rgba(0,0,0,0.3)" }}>{e.date}</span>
            </div>
            <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)", marginTop: 2 }}>{e.detail}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 5. Cohort outcome correlation ── */
const ARCHETYPE_HISTORY = { "القناص المنضبط": 78, "الثعلب الهادئ": 65, "الصياد المتردد": 52, "المحارب المتذبذب": 41, "المقامر المندفع": 19 };
function CohortCorrelation({ arch }) {
  const rate = ARCHETYPE_HISTORY[arch.title] ?? 50;
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 16 }}>
        <IconFrame icon={arch.icon} color={arch.color} shape="hex" size={58} />
        <div>
          <p style={{ fontSize: 11, color: "rgba(0,0,0,0.5)", fontWeight: 600 }}>متداولون بنفس نمط "{arch.title}"</p>
          <p style={{ fontSize: 26, fontWeight: 900, color: arch.color, fontFamily: mono }}>{rate}%</p>
          <p style={{ fontSize: 10, color: "rgba(0,0,0,0.35)" }}>نسبة نجاحهم التاريخية على المنصة</p>
        </div>
      </div>
      <div style={{ height: 10, borderRadius: 5, background: "rgba(0,0,0,0.05)", position: "relative" }}>
        <div style={{ position: "absolute", top: -3, left: "50%", width: 2, height: 16, background: "rgba(0,0,0,0.3)" }} />
        <div style={{ height: "100%", width: `${rate}%`, borderRadius: 5, background: `linear-gradient(90deg,${arch.color}60,${arch.color})`, boxShadow: `0 0 10px ${arch.color}60` }} />
      </div>
      <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.28)", marginTop: 8 }}>الخط الأبيض = خط الأساس 50% لعموم المتداولين — بيانات تجريبية للمعاينة</p>
    </div>
  );
}

/* ── 6. One-click case study export ── */
function CaseStudyExport({ s, arch, verdict }) {
  const [show, setShow] = useState(false);
  const meta = VERDICT_META[verdict.verdict];
  return (
    <div>
      <button onClick={() => setShow(true)} style={{
        display: "flex", alignItems: "center", gap: 10, padding: "13px 20px", borderRadius: 14, cursor: "pointer",
        background: "linear-gradient(135deg,rgba(0,122,255,0.22),rgba(0,122,255,0.08))", border: "1px solid rgba(0,122,255,0.4)",
        color: GOLD_LIGHT, fontFamily: font, fontSize: 13, fontWeight: 700, boxShadow: `0 0 16px ${GOLD}30`,
      }}><Icon name="file" size={14} color={GOLD_LIGHT} /> توليد تقرير الحالة جاهز للإرسال</button>
      <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.32)", marginTop: 10 }}>يولّد ملخصاً منسّقاً بالقرار والمقاييس الحرجة، جاهز للطباعة أو الحفظ كـ PDF مباشرة من نافذة الطباعة.</p>
      {show && (
        <div onClick={() => setShow(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.78)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={e => e.stopPropagation()} style={{
            background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.08)", borderRadius: 18, padding: 30, maxWidth: 520, width: "100%",
            maxHeight: "85vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
          }}>
            <p style={{ fontSize: 10, color: GOLD_LIGHT, fontWeight: 800, letterSpacing: ".12em" }}>تقرير حالة المتداول</p>
            <p style={{ fontSize: 20, fontWeight: 900, color: "#1D1D1F", margin: "6px 0 18px" }}>ملخّص تنفيذي</p>
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12, background: `${meta.color}12`, border: `1px solid ${meta.color}35`, marginBottom: 16 }}>
              <span style={{ fontSize: 22 }}>{meta.icon}</span>
              <div><p style={{ fontSize: 14, fontWeight: 800, color: meta.color }}>{meta.label}</p><p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)" }}>نمط المتداول: {arch.title}</p></div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
              {[["صافي الربح", (s.total >= 0 ? "+" : "") + "$" + s.total.toFixed(0)], ["نسبة الفوز", s.wr + "%"], ["Profit Factor", s.profitFactor.toFixed(2)], ["أقصى تراجع", s.maxDrawdownPct + "%"]].map(([l, v]) => (
                <div key={l} style={{ background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "8px 12px" }}>
                  <p style={{ fontSize: 15, fontWeight: 800, color: GOLD_LIGHT, fontFamily: mono }}>{v}</p>
                  <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)" }}>{l}</p>
                </div>
              ))}
            </div>
            <p style={{ fontSize: 11, color: "rgba(0,0,0,0.5)", lineHeight: 1.7, marginBottom: 20 }}>{arch.desc}</p>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => window.print()} style={{ flex: 1, padding: "11px", borderRadius: 10, border: "none", cursor: "pointer", background: GOLD, color: "#fff", fontWeight: 800, fontSize: 12.5, fontFamily: font }}><Icon name="printer" size={14} color="#fff" /> طباعة / حفظ PDF</button>
              <button onClick={() => setShow(false)} style={{ padding: "11px 18px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.12)", cursor: "pointer", background: "transparent", color: "rgba(0,0,0,0.6)", fontWeight: 700, fontSize: 12.5, fontFamily: font }}>إغلاق</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   DEEPER BEHAVIORAL ANALYSIS
   ══════════════════════════════════════════════════════════ */

/* ── 1. Fatigue index — quality drop across same-day trade order ── */
function computeFatigue(sorted) {
  const dayGroups = {};
  sorted.forEach(t => { (dayGroups[t.date] = dayGroups[t.date] || []).push(t); });
  const buckets = { "1": [], "2": [], "3": [], "4+": [] };
  Object.values(dayGroups).forEach(day => {
    day.forEach((t, i) => { buckets[i === 0 ? "1" : i === 1 ? "2" : i === 2 ? "3" : "4+"].push(t); });
  });
  return Object.entries(buckets).map(([k, arr]) => ({
    key: k, n: arr.length, wr: arr.length ? Math.round(arr.filter(t => t.pnl > 0).length / arr.length * 100) : null,
  }));
}
function FatigueIndex({ sorted }) {
  const data = useMemo(() => computeFatigue(sorted), [sorted]);
  const first = data.find(d => d.wr != null)?.wr ?? 0;
  const last = [...data].reverse().find(d => d.wr != null)?.wr ?? 0;
  const declining = last < first - 8;
  return (
    <div>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", height: 90, marginBottom: 12 }}>
        {data.map(d => {
          const h = d.wr != null ? Math.max(4, (d.wr / 100) * 78) : 4;
          const c = d.wr == null ? "rgba(0,0,0,0.1)" : d.wr >= 55 ? GREEN : d.wr >= 40 ? AMBER : RED;
          return (
            <div key={d.key} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: c, fontFamily: mono }}>{d.wr != null ? d.wr + "%" : "—"}</span>
              <div style={{ width: "100%", height: h, borderRadius: 6, background: `linear-gradient(180deg,${c},${c}70)`, boxShadow: `0 0 10px ${c}45` }} />
              <span style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)" }}>الصفقة {d.key}</span>
            </div>
          );
        })}
      </div>
      <p style={{ fontSize: 11, color: declining ? AMBER : "rgba(0,0,0,0.45)", fontWeight: declining ? 700 : 500 }}>
        {declining ? `جودة القرار تنخفض واضح بعد الصفقة الثالثة باليوم الواحد — فكّر بحد أقصى ${3} صفقات باليوم.` : "لا يوجد تراجع واضح بالجودة مع زيادة عدد صفقات اليوم."}
      </p>
    </div>
  );
}

/* ── 2. Data-driven stop-trading trigger ── */
function computeStopTrigger(sorted) {
  const dayGroups = {};
  sorted.forEach(t => { (dayGroups[t.date] = dayGroups[t.date] || []).push(t); });
  const buckets = [
    { label: "قبل أي خسارة باليوم", test: r => r >= 0 },
    { label: "بعد خسارة حتى -$50", test: r => r < 0 && r >= -50 },
    { label: "بعد خسارة -$50 إلى -$100", test: r => r < -50 && r >= -100 },
    { label: "بعد خسارة تتجاوز -$100", test: r => r < -100 },
  ].map(b => ({ ...b, wins: 0, total: 0 }));
  Object.values(dayGroups).forEach(day => {
    let running = 0;
    day.forEach(t => {
      const b = buckets.find(b => b.test(running));
      if (b) { b.total++; if (t.pnl > 0) b.wins++; }
      running += t.pnl;
    });
  });
  return buckets.map(b => ({ ...b, wr: b.total ? Math.round(b.wins / b.total * 100) : null }));
}
function StopTradingTrigger({ sorted }) {
  const buckets = useMemo(() => computeStopTrigger(sorted), [sorted]);
  const withData = buckets.filter(b => b.wr != null);
  const worst = withData.length ? withData.reduce((w, b) => b.wr < w.wr ? b : w) : null;
  return (
    <div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
        {buckets.map(b => (
          <div key={b.label}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ fontSize: 11.5, color: worst && b.label === worst.label ? RED : "rgba(0,0,0,0.6)", fontWeight: worst && b.label === worst.label ? 800 : 600 }}>{b.label}</span>
              <span style={{ fontSize: 11.5, fontWeight: 800, fontFamily: mono, color: b.wr == null ? "rgba(0,0,0,0.25)" : b.wr >= 50 ? GREEN : RED }}>{b.wr != null ? b.wr + "%" : "لا بيانات"}</span>
            </div>
            <div style={{ height: 7, borderRadius: 4, background: "rgba(0,0,0,0.04)" }}>
              {b.wr != null && <div style={{ height: "100%", width: b.wr + "%", borderRadius: 4, background: b.wr >= 50 ? GREEN : RED, boxShadow: `0 0 8px ${b.wr >= 50 ? GREEN : RED}60` }} />}
            </div>
          </div>
        ))}
      </div>
      {worst && worst.wr < 45 && (
        <div style={{ padding: "10px 14px", borderRadius: 10, background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)" }}>
          <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.75)", fontWeight: 600 }}>
            خط توقف مقترح بناءً على بياناتك: عندما تتجاوز خسارة اليوم <b style={{ color: RED }}>{worst.label.replace("بعد خسارة ", "")}</b>، نسبة فوز الصفقة التالية تنخفض إلى <b style={{ color: RED }}>{worst.wr}%</b> فقط.
          </p>
        </div>
      )}
    </div>
  );
}

/* ── 3. Factor impact ranking ── */
function computeImpactFactors(s) {
  const range = arr => arr.length ? Math.max(...arr) - Math.min(...arr) : 0;
  const sessionTotals = {}, dayTotals = {};
  s.matrix.forEach(row => row.forEach(cell => {
    sessionTotals[cell.session] = (sessionTotals[cell.session] || 0) + cell.pnl;
    dayTotals[cell.day] = (dayTotals[cell.day] || 0) + cell.pnl;
  }));
  const factors = [
    { label: "إعداد الدخول", v: range(s.setupStats.map(x => x.pnl)), icon: <Icon name="clipboard" size={13} /> },
    { label: "الرمز المتداول", v: range(s.symbolStats.map(x => x.pnl)), icon: <Icon name="shuffle" size={13} /> },
    { label: "جلسة التداول", v: range(Object.values(sessionTotals)), icon: <Icon name="activity" size={13} /> },
    { label: "يوم الأسبوع", v: range(Object.values(dayTotals)), icon: <Icon name="calendar" size={13} /> },
  ].sort((a, b) => b.v - a.v);
  const max = factors[0]?.v || 1;
  return factors.map(f => ({ ...f, pct: Math.round((f.v / max) * 100) }));
}
function ImpactRanking({ s }) {
  const factors = useMemo(() => computeImpactFactors(s), [s]);
  const palette = [GOLD, "#007AFF", PURPLE, "#FF6B35"];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {factors.map((f, i) => (
        <div key={f.label}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: "rgba(0,0,0,0.7)", fontWeight: 600 }}>{f.icon} {f.label} {i === 0 && <span style={{ color: palette[0], fontWeight: 800 }}>· الأكثر تأثيراً</span>}</span>
            <span style={{ fontSize: 11, color: "rgba(0,0,0,0.35)", fontFamily: mono }}>${f.v.toFixed(0)} فرق</span>
          </div>
          <div style={{ height: 9, borderRadius: 5, background: "rgba(0,0,0,0.04)" }}>
            <div style={{ height: "100%", width: f.pct + "%", borderRadius: 5, background: `linear-gradient(90deg,${palette[i % palette.length]}70,${palette[i % palette.length]})`, boxShadow: `0 0 9px ${palette[i % palette.length]}55` }} />
          </div>
        </div>
      ))}
      <p style={{ fontSize: 10, color: "rgba(0,0,0,0.28)" }}>الفرق = مدى تباعد النتائج بين أفضل وأسوأ فئة ضمن كل عامل — كلما زاد، كان العامل أكثر تحكّماً بنتيجتك</p>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   PREDICTION & PROACTIVITY
   ══════════════════════════════════════════════════════════ */

/* ── 4. Smart proactive alerts ── */
function computeSmartAlerts(s) {
  const alerts = [];
  const lastDate = s.sorted[s.sorted.length - 1]?.date;
  const today = s.sorted.filter(t => t.date === lastDate);
  const todayPnl = today.reduce((a, t) => a + t.pnl, 0);
  if (todayPnl < -80) alerts.push({ icon: <Icon name="alertTriangle" size={14} color={RED} />, text: `خسارة اليوم الحالي تجاوزت $${Math.abs(todayPnl).toFixed(0)} — قريب من حد التوقف المقترح`, color: RED });
  const last3 = s.sorted.slice(-3);
  if (last3.length === 3 && last3.every(t => !t.sl)) alerts.push({ icon: <Icon name="warning" size={14} color={AMBER} />, text: "3 صفقات متتالية بدون وقف خسارة", color: AMBER });
  if (s.lossStreak >= 4) alerts.push({ icon: <Icon name="activity" size={14} color={AMBER} />, text: `سلسلة خسارة وصلت ${s.lossStreak} صفقات متتالية`, color: AMBER });
  if (s.maxDrawdownPct >= 20) alerts.push({ icon: <Icon name="trendDown" size={14} color={RED} />, text: `التراجع الحالي عند ${s.maxDrawdownPct}% من القمة`, color: RED });
  if (!alerts.length) alerts.push({ icon: <Icon name="check" size={14} color={GREEN} />, text: "لا توجد تنبيهات نشطة حالياً — الوضع مستقر", color: GREEN });
  return alerts;
}
function SmartAlertsBar({ s }) {
  const alerts = useMemo(() => computeSmartAlerts(s), [s]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {alerts.map((a, i) => (
        <div key={i} style={{
          display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 12,
          background: `${a.color}0f`, border: `1px solid ${a.color}30`,
        }}>
          <span style={{ width: 7, height: 7, borderRadius: "50%", background: a.color, boxShadow: `0 0 7px ${a.color}`, flexShrink: 0, animation: a.color !== GREEN ? "iconPulse 1.8s ease-in-out infinite" : "none" }} />
          <span style={{ fontSize: 12, color: "rgba(0,0,0,0.8)", fontWeight: 600 }}>{a.icon} {a.text}</span>
        </div>
      ))}
    </div>
  );
}

/* ── 5. Best version of yourself ── */
function computeWeeklyPerf(sorted) {
  const t0 = new Date(sorted[0].date).getTime();
  const weekOf = d => Math.floor((new Date(d).getTime() - t0) / (7 * 86400000));
  const buckets = {};
  sorted.forEach(t => {
    const w = weekOf(t.date);
    if (!buckets[w]) buckets[w] = { wins: 0, n: 0 };
    buckets[w].n++; if (t.pnl > 0) buckets[w].wins++;
  });
  return Object.entries(buckets).map(([w, b]) => ({ week: Number(w) + 1, wr: Math.round(b.wins / b.n * 100), n: b.n })).sort((a, b) => a.week - b.week);
}
function BestSelfGauge({ sorted }) {
  const weekly = useMemo(() => computeWeeklyPerf(sorted), [sorted]);
  const eligible = weekly.filter(w => w.n >= 3);
  const best = eligible.length ? eligible.reduce((b, w) => w.wr > b.wr ? w : b) : weekly[0];
  const current = weekly[weekly.length - 1];
  const gap = best.wr - current.wr;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
      <div style={{ textAlign: "center" }}>
        <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>أفضل نسخة (أسبوع {best.week})</p>
        <p style={{ fontSize: 30, fontWeight: 900, color: GOLD_LIGHT, fontFamily: mono, margin: "4px 0" }}>{best.wr}%</p>
      </div>
      <div style={{ fontSize: 22, color: "rgba(0,0,0,0.2)" }}>vs</div>
      <div style={{ textAlign: "center" }}>
        <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>الأسبوع الحالي</p>
        <p style={{ fontSize: 30, fontWeight: 900, color: current.wr >= best.wr ? GREEN : "#1D1D1F", fontFamily: mono, margin: "4px 0" }}>{current.wr}%</p>
      </div>
      <div style={{ flex: 1, minWidth: 160 }}>
        <div style={{ height: 8, borderRadius: 4, background: "rgba(0,0,0,0.05)" }}>
          <div style={{ height: "100%", width: `${Math.min(100, (current.wr / (best.wr || 1)) * 100)}%`, borderRadius: 4, background: `linear-gradient(90deg,${GOLD}80,${GOLD_LIGHT})`, boxShadow: `0 0 9px ${GOLD_LIGHT}60` }} />
        </div>
        <p style={{ fontSize: 11, color: gap <= 0 ? GREEN : "rgba(0,0,0,0.45)", marginTop: 8, fontWeight: 600 }}>
          {gap <= 0 ? "أنت حالياً بأفضل مستوى وصلت له!" : `على بُعد ${gap}% من الوصول لأفضل نسخة سبق ووصلتها.`}
        </p>
      </div>
    </div>
  );
}

/* ── 6. Account scaling simulator ── */
function AccountScaling({ s }) {
  const [mult, setMult] = useState(1);
  const scaledCurve = useMemo(() => s.equityCurve.map(d => ({ date: d.date, cum: d.cum * mult })), [s, mult]);
  const chip = (m, active) => ({
    padding: "7px 16px", borderRadius: 9, cursor: "pointer", fontSize: 12, fontWeight: 800, fontFamily: mono,
    border: `1px solid ${active ? "rgba(0,122,255,0.5)" : "rgba(0,0,0,0.1)"}`,
    background: active ? "linear-gradient(135deg,rgba(0,122,255,0.28),rgba(0,122,255,0.12))" : "rgba(0,0,0,0.03)",
    color: active ? GOLD_LIGHT : "rgba(0,0,0,0.45)", boxShadow: active ? `0 0 12px ${GOLD}40` : "none", transition: "all .15s",
  });
  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {[1, 2, 5, 10].map(m => <button key={m} onClick={() => setMult(m)} style={chip(m, mult === m)}>×{m}</button>)}
      </div>
      <EquityChart data={scaledCurve} h={180} />
      <div style={{ display: "flex", gap: 12, marginTop: 14 }}>
        <div style={{ flex: 1, background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "9px 12px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 800, color: s.total >= 0 ? GREEN : RED, fontFamily: mono }}>{s.total * mult >= 0 ? "+" : ""}${(s.total * mult).toFixed(0)}</p>
          <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", marginTop: 3 }}>صافي الربح المتوقّع</p>
        </div>
        <div style={{ flex: 1, background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "9px 12px", textAlign: "center" }}>
          <p style={{ fontSize: 16, fontWeight: 800, color: RED, fontFamily: mono }}>${(s.maxDD * mult).toFixed(0)}</p>
          <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", marginTop: 3 }}>أقصى تراجع بالدولار المتوقّع</p>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   ENGAGEMENT & MOTIVATION
   ══════════════════════════════════════════════════════════ */

/* ── 7. AI coach note ── */
function generateCoachNote(s, arch) {
  const notes = [];
  if (s.wrSecond >= s.wrFirst) notes.push(`لاحظت تحسّناً بنسبة الفوز من ${s.wrFirst}% إلى ${s.wrSecond}% بين النصف الأول والثاني من الفترة — استمر على نفس المسار.`);
  else notes.push(`نسبة الفوز تراجعت من ${s.wrFirst}% إلى ${s.wrSecond}% بالنصف الثاني — يستحق مراجعة إذا تغيّر شي بخطتك أو حالتك الذهنية بهالفترة.`);
  if (s.noSL > 0) notes.push(`في ${s.noSL} صفقة بدون وقف خسارة محدد — هاي أول نقطة لازم تتصفّر بالفترة الجاية قبل أي تطوير تاني.`);
  if (s.lossStreak >= 4) notes.push(`أطول سلسلة خسارة وصلت ${s.lossStreak} صفقات متتالية — قاعدة "توقف بعد 3 خسائر متتالية بنفس اليوم" ممكن تحميك من التصعيد العاطفي.`);
  notes.push(`نمطك العام هلأ أقرب لـ"${arch.title}" — ${arch.desc}`);
  return notes;
}
function CoachNote({ s, arch }) {
  const notes = useMemo(() => generateCoachNote(s, arch), [s, arch]);
  return (
    <div style={{ display: "flex", gap: 16 }}>
      <div style={{
        width: 44, height: 44, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 20, background: `radial-gradient(circle,${GOLD}35,${GOLD}08 70%)`, border: `1px solid ${GOLD}60`, boxShadow: `0 0 14px ${GOLD}45`,
      }}><Icon name="brain" size={20} color={GOLD} /></div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
        {notes.map((n, i) => (
          <p key={i} style={{ fontSize: 12.5, color: "rgba(0,0,0,0.75)", lineHeight: 1.75, paddingRight: 12, borderRight: `2px solid ${GOLD}35` }}>{n}</p>
        ))}
        <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.28)", marginTop: 4 }}>ملاحظات تُولَّد تلقائياً أسبوعياً بناءً على أحدث بيانات الأداء</p>
      </div>
    </div>
  );
}

/* ── 8. Discipline badges ── */
function computeBadges(s) {
  return [
    { icon: <Icon name="award" size={19} color={GOLD_LIGHT} />, label: "أسبوع بلا مخالفة", earned: s.weeklySL.some(w => w.pct === 100), color: GOLD_LIGHT },
    { icon: <Icon name="shield" size={19} color={GREEN} />, label: "حماية كاملة بوقف الخسارة", earned: s.noSL === 0, color: GREEN },
    { icon: <Icon name="trendUp" size={19} color="#007AFF" />, label: "ثبات أو تحسّن بالأداء", earned: s.wrSecond >= s.wrFirst, color: "#007AFF" },
    { icon: <Icon name="activity" size={19} color={PURPLE} />, label: "تراجع أقل من 15%", earned: s.maxDrawdownPct < 15, color: PURPLE },
    { icon: <Icon name="zap" size={19} color={AMBER} />, label: "Profit Factor أعلى من 2", earned: s.profitFactor >= 2, color: AMBER },
    { icon: <Icon name="clipboard" size={19} color="#5856D6" />, label: "انضباط أعلى من 70%", earned: s.weeklyDiscipline.some(w => w.pct >= 70), color: "#5856D6" },
  ];
}
function BadgeGrid({ s }) {
  const badges = useMemo(() => computeBadges(s), [s]);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(96px,1fr))", gap: 12 }}>
      {badges.map(b => (
        <div key={b.label} style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 7, padding: "14px 8px", borderRadius: 14,
          background: b.earned ? `${b.color}12` : "rgba(0,0,0,0.02)", border: `1px solid ${b.earned ? b.color + "40" : "rgba(0,0,0,0.06)"}`,
          opacity: b.earned ? 1 : 0.4, transition: "all .15s",
        }}>
          <div style={{
            width: 40, height: 40, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19,
            background: b.earned ? `radial-gradient(circle,${b.color}35,${b.color}08 70%)` : "rgba(0,0,0,0.04)",
            border: `1px solid ${b.earned ? b.color + "60" : "rgba(0,0,0,0.08)"}`,
            boxShadow: b.earned ? `0 0 14px ${b.color}50` : "none", filter: b.earned ? "none" : "grayscale(1)",
          }}>{b.icon}</div>
          <p style={{ fontSize: 9.5, textAlign: "center", color: b.earned ? "rgba(0,0,0,0.8)" : "rgba(0,0,0,0.35)", fontWeight: 700, lineHeight: 1.3 }}>{b.label}</p>
        </div>
      ))}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   MOCK DATA
   ══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   THEME
   ══════════════════════════════════════════════════════════ */
const GC_UI = { "A+": GREEN, A: GREEN, "B+": AMBER, B: AMBER, C: GOLD, D: RED };
const SESSION_COL = { "لندن": CYAN, "نيويورك": GOLD_LIGHT, "التقاء لندن-نيويورك": PURPLE, "آسيوية": AMBER };

/* ── line-icon set (feather-style, no emoji) ── */
function Icon({ name, size = 14, color = "currentColor", style }) {
  const p = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", style };
  switch (name) {
    case "search": return <svg {...p}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>;
    case "warning": return <svg {...p}><path d="M12 3 L2 20 L22 20 Z" /><line x1="12" y1="9.5" x2="12" y2="13.5" /><circle cx="12" cy="16.7" r="0.7" fill={color} stroke="none" /></svg>;
    case "ban": return <svg {...p}><circle cx="12" cy="12" r="9" /><line x1="5.5" y1="5.5" x2="18.5" y2="18.5" /></svg>;
    case "x": return <svg {...p}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
    case "image": return <svg {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>;
    case "list": return <svg {...p}><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>;
    case "grid": return <svg {...p}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
    case "menu": return <svg {...p}><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>;
    case "chevronRight": return <svg {...p}><polyline points="9 18 15 12 9 6" /></svg>;
    case "file": return <svg {...p}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /><line x1="9" y1="7" x2="15" y2="7" /><line x1="9" y1="11" x2="15" y2="11" /></svg>;
    case "trendUp": return <svg {...p}><polyline points="23 6 13.5 15.5 8.5 10.5 1 18" /><polyline points="17 6 23 6 23 12" /></svg>;
    case "trendDown": return <svg {...p}><polyline points="23 18 13.5 8.5 8.5 13.5 1 6" /><polyline points="17 18 23 18 23 12" /></svg>;
    case "calendar": return <svg {...p}><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>;
    case "download": return <svg {...p}><path d="M12 3v12" /><polyline points="7 11 12 16 17 11" /><line x1="5" y1="21" x2="19" y2="21" /></svg>;
    case "columns": return <svg {...p}><rect x="3" y="3" width="7" height="18" rx="1" /><rect x="14" y="3" width="7" height="18" rx="1" /></svg>;
    case "flag": return <svg {...p}><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" /><line x1="4" y1="22" x2="4" y2="15" /></svg>;
    case "printer": return <svg {...p}><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></svg>;
    case "shield": return <svg {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>;
    case "check": return <svg {...p}><polyline points="20 6 9 17 4 12" /></svg>;
    case "zap": return <svg {...p}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>;
    case "shuffle": return <svg {...p}><polyline points="16 3 21 3 21 8" /><line x1="4" y1="20" x2="21" y2="3" /><polyline points="21 16 21 21 16 21" /><line x1="15" y1="15" x2="21" y2="21" /><line x1="4" y1="4" x2="9" y2="9" /></svg>;
    case "activity": return <svg {...p}><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>;
    case "dice": return <svg {...p}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1.3" fill={color} /><circle cx="16" cy="16" r="1.3" fill={color} /><circle cx="12" cy="12" r="1.3" fill={color} /></svg>;
    case "compass": return <svg {...p}><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" /></svg>;
    case "sliders": return <svg {...p}><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg>;
    case "checkCircle": return <svg {...p}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>;
    case "alertCircle": return <svg {...p}><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>;
    case "bulb": return <svg {...p}><path d="M9 18h6" /><path d="M10 22h4" /><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z" /></svg>;
    case "brain": return <svg {...p}><path d="M9 4a3 3 0 0 0-3 3v1a2.5 2.5 0 0 0-1 4.5A3 3 0 0 0 7 18h2V4z" /><path d="M15 4a3 3 0 0 1 3 3v1a2.5 2.5 0 0 1 1 4.5A3 3 0 0 1 17 18h-2V4z" /></svg>;
    case "target": return <svg {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5.5" /><circle cx="12" cy="12" r="2" fill={color} stroke="none" /></svg>;
    case "moon": return <svg {...p}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>;
    case "dollarSign": return <svg {...p}><line x1="12" y1="1" x2="12" y2="23" /><path d="M17 5.5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>;
    case "package": return <svg {...p}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg>;
    case "barChart": return <svg {...p}><line x1="12" y1="20" x2="12" y2="10" /><line x1="18" y1="20" x2="18" y2="4" /><line x1="6" y1="20" x2="6" y2="16" /></svg>;
    case "heart": return <svg {...p}><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>;
    case "clipboard": return <svg {...p}><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" /></svg>;
    case "alertTriangle": return <svg {...p}><path d="M12 3 L2 20 L22 20 Z" /><line x1="12" y1="9.5" x2="12" y2="13.5" /><circle cx="12" cy="16.7" r="0.7" fill={color} stroke="none" /></svg>;
    case "wind": return <svg {...p}><path d="M9.59 4.59A2 2 0 1 1 11 8H2" /><path d="M12.59 19.41A2 2 0 1 0 14 16H2" /><path d="M17.73 7.73A2.5 2.5 0 1 1 19.5 12H2" /></svg>;
    case "repeat": return <svg {...p}><polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></svg>;
    case "battery": return <svg {...p}><rect x="1" y="6" width="18" height="12" rx="2" /><line x1="23" y1="13" x2="23" y2="11" /></svg>;
    case "award": return <svg {...p}><circle cx="12" cy="8" r="7" /><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" /></svg>;
    case "pause": return <svg {...p}><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>;
    case "quote": return <svg {...p}><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V21z" /><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v4z" /></svg>;
    default: return null;
  }
}

function Badge({ label, color }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", padding: "2.5px 9px", borderRadius: 7, fontSize: 10.5, fontWeight: 800,
      background: `${color}18`, color, border: `1px solid ${color}40`, whiteSpace: "nowrap",
    }}>{label}</span>
  );
}

function ToolChip({ active, onClick, icon, children, danger }) {
  return (
    <button onClick={onClick} style={{
      padding: "8px 13px", borderRadius: 10, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: font,
      display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", transition: "all .15s",
      border: `1px solid ${danger ? "rgba(239,68,68,0.35)" : active ? "rgba(0,122,255,0.5)" : "rgba(0,0,0,0.08)"}`,
      background: active ? "linear-gradient(135deg,rgba(0,122,255,0.28),rgba(0,122,255,0.12))" : "rgba(0,0,0,0.03)",
      color: danger ? RED : active ? GOLD_LIGHT : "rgba(0,0,0,0.45)",
      boxShadow: active ? `0 0 10px ${GOLD}35` : "none",
    }}>{icon}{children}</button>
  );
}

/* ══════════════════════════════════════════════════════════
   ANOMALY DETECTION — flags suspicious duplicate results
   ══════════════════════════════════════════════════════════ */
function computeSuspiciousIds(trades) {
  const counts = {};
  trades.forEach(t => { const k = Math.round(t.pnl); counts[k] = (counts[k] || 0) + 1; });
  const suspiciousVals = new Set(Object.entries(counts).filter(([, c]) => c >= 4).map(([k]) => Number(k)));
  return new Set(trades.filter(t => suspiciousVals.has(Math.round(t.pnl))).map(t => t.id));
}

/* ══════════════════════════════════════════════════════════
   FILTER BAR — search, dropdowns, date range, presets
   ══════════════════════════════════════════════════════════ */
const EMPTY_FILTERS = { search: "", direction: "all", session: "all", setup: "all", grade: "all", mistakesOnly: false, noSLOnly: false, dateFrom: "", dateTo: "" };
function FilterBar({ filters, setFilters, meta, maxDate }) {
  const selStyle = {
    padding: "8px 12px", borderRadius: 10, fontSize: 12, fontFamily: font, fontWeight: 600,
    background: "rgba(0,0,0,0.03)", border: "1px solid rgba(0,0,0,0.08)", color: "rgba(0,0,0,0.75)",
    outline: "none", cursor: "pointer",
  };
  const dirty = Object.keys(EMPTY_FILTERS).some(k => filters[k] !== EMPTY_FILTERS[k]);
  const shiftDate = (days) => {
    const d = new Date(maxDate); d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  };
  const presets = [
    { label: "هذا الأسبوع", apply: () => setFilters(f => ({ ...f, dateFrom: shiftDate(7), dateTo: maxDate })) },
    { label: "الشهر الماضي", apply: () => setFilters(f => ({ ...f, dateFrom: shiftDate(30), dateTo: maxDate })) },
    { label: "أخطاء حرجة", apply: () => setFilters(f => ({ ...f, mistakesOnly: true, noSLOnly: true })) },
    { label: "بدون وقف خسارة", apply: () => setFilters(f => ({ ...f, noSLOnly: true })) },
    { label: "أفضل الصفقات (A+)", apply: () => setFilters(f => ({ ...f, grade: "A+" })) },
  ];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 200px", minWidth: 160 }}>
          <Icon name="search" size={14} color="rgba(0,0,0,0.35)" style={{ position: "absolute", top: "50%", right: 12, transform: "translateY(-50%)", pointerEvents: "none" }} />
          <input
            value={filters.search} onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
            placeholder="بحث بالرمز أو الإعداد..."
            style={{ ...selStyle, cursor: "text", width: "100%", paddingLeft: 12, paddingRight: 34 }}
          />
        </div>
        <select style={selStyle} value={filters.direction} onChange={e => setFilters(f => ({ ...f, direction: e.target.value }))}>
          <option value="all">كل الاتجاهات</option><option value="L">Long فقط</option><option value="S">Short فقط</option>
        </select>
        <select style={selStyle} value={filters.session} onChange={e => setFilters(f => ({ ...f, session: e.target.value }))}>
          <option value="all">كل الجلسات</option>
          {meta.sessions.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select style={selStyle} value={filters.setup} onChange={e => setFilters(f => ({ ...f, setup: e.target.value }))}>
          <option value="all">كل الإعدادات</option>
          {meta.setups.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select style={selStyle} value={filters.grade} onChange={e => setFilters(f => ({ ...f, grade: e.target.value }))}>
          <option value="all">كل الدرجات</option>
          {meta.grades.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Icon name="calendar" size={13} color="rgba(0,0,0,0.35)" />
          <input type="date" value={filters.dateFrom} onChange={e => setFilters(f => ({ ...f, dateFrom: e.target.value }))} style={{ ...selStyle, colorScheme: "dark" }} />
          <span style={{ color: "rgba(0,0,0,0.3)", fontSize: 11 }}>إلى</span>
          <input type="date" value={filters.dateTo} onChange={e => setFilters(f => ({ ...f, dateTo: e.target.value }))} style={{ ...selStyle, colorScheme: "dark" }} />
        </div>
        <ToolChip active={filters.mistakesOnly} onClick={() => setFilters(f => ({ ...f, mistakesOnly: !f.mistakesOnly }))} icon={<Icon name="warning" size={12} />}>فيها أخطاء فقط</ToolChip>
        <ToolChip active={filters.noSLOnly} onClick={() => setFilters(f => ({ ...f, noSLOnly: !f.noSLOnly }))} icon={<Icon name="ban" size={12} />}>بدون SL فقط</ToolChip>
        {dirty && <ToolChip danger onClick={() => setFilters(EMPTY_FILTERS)} icon={<Icon name="x" size={11} />}>إعادة تعيين</ToolChip>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.32)", fontWeight: 700 }}>فلاتر جاهزة:</span>
        {presets.map(p => (
          <button key={p.label} onClick={p.apply} style={{
            padding: "5px 12px", borderRadius: 8, fontSize: 10.5, fontWeight: 700, cursor: "pointer", fontFamily: font,
            background: "rgba(0,122,255,0.06)", border: "1px solid rgba(0,122,255,0.22)", color: GOLD_LIGHT,
          }}>{p.label}</button>
        ))}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   SUMMARY STRIP
   ══════════════════════════════════════════════════════════ */
function SummaryStrip({ rows }) {
  const total = rows.reduce((a, t) => a + t.pnl, 0);
  const wins = rows.filter(t => t.pnl > 0).length;
  const wr = rows.length ? Math.round((wins / rows.length) * 100) : 0;
  const avgRR = rows.length ? (rows.reduce((a, t) => a + t.rr, 0) / rows.length).toFixed(1) : "0.0";
  const items = [
    { l: "الصفقات المعروضة", v: rows.length, c: GOLD_LIGHT },
    { l: "صافي الربح", v: (total >= 0 ? "+" : "") + "$" + total.toFixed(0), c: total >= 0 ? GREEN : RED },
    { l: "نسبة الفوز", v: wr + "%", c: wr >= 55 ? GREEN : wr >= 40 ? AMBER : RED },
    { l: "متوسط RR", v: avgRR + ":1", c: CYAN },
  ];
  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      {items.map(it => (
        <div key={it.l} style={{ flex: "1 1 130px", background: "rgba(0,0,0,0.025)", border: "1px solid rgba(0,0,0,0.06)", borderRadius: 12, padding: "10px 14px" }}>
          <p style={{ fontSize: 17, fontWeight: 900, color: it.c, fontFamily: mono }}>{it.v}</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700, marginTop: 3 }}>{it.l}</p>
        </div>
      ))}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   GALLERY VIEW
   ══════════════════════════════════════════════════════════ */
function ChartThumb({ t }) {
  if (t.image) return <img src={t.image} alt="" style={{ width: "100%", height: 78, objectFit: "cover", borderRadius: 10, display: "block" }} />;
  const win = t.pnl >= 0, col = win ? GREEN : RED;
  const seedNum = t.id * 37 % 100;
  const bars = Array.from({ length: 10 }, (_, i) => 20 + ((seedNum + i * 17) % 60));
  return (
    <div style={{ position: "relative", width: "100%", height: 78, borderRadius: 10, overflow: "hidden", background: "linear-gradient(160deg,#1a140a,#0e0a05)" }}>
      <svg viewBox="0 0 100 60" width="100%" height="100%" preserveAspectRatio="none">
        <polyline points={bars.map((b, i) => `${i * 11},${60 - b * 0.6}`).join(" ")} fill="none" stroke={col} strokeWidth="1.6" opacity="0.85" style={{ filter: `drop-shadow(0 0 3px ${col})` }} />
      </svg>
      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "rgba(0,0,0,0.65)", padding: "3px 7px", display: "flex", justifyContent: "space-between" }}>
        <span style={{ fontSize: 9, color: "#fff", fontWeight: 800 }}>{t.symbol}</span>
        <span style={{ fontSize: 9, color: col, fontWeight: 800, fontFamily: mono }}>{win ? "+" : ""}${t.pnl}</span>
      </div>
    </div>
  );
}
function GalleryView({ rows, onSelect }) {
  if (!rows.length) return <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 30 }}>لا توجد صفقات موثّقة بصورة ضمن الفلتر الحالي</p>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(128px,1fr))", gap: 10 }}>
      {rows.map(t => (
        <div key={t.id} onClick={() => onSelect(t)} style={{ cursor: "pointer" }}>
          <ChartThumb t={t} />
        </div>
      ))}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   MOBILE CARD VIEW — shown only under 680px via CSS
   ══════════════════════════════════════════════════════════ */
function MobileCards({ rows, onSelect }) {
  return (
    <div className="responsive-cards-wrap">
      {rows.length === 0 && <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 30 }}>لا توجد صفقات ضمن الفلتر الحالي</p>}
      {rows.map(t => {
        const isW = t.pnl >= 0, accent = isW ? GREEN : RED, gc = GC_UI[t.grade] || accent;
        return (
          <div key={t.id} onClick={() => onSelect(t)} style={{
            display: "flex", flexDirection: "column", gap: 8, padding: "13px 14px", borderRadius: 12, cursor: "pointer",
            background: "rgba(0,0,0,0.025)", borderRight: `3px solid ${accent}`, border: "1px solid rgba(0,0,0,0.06)",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: 800, color: "#1D1D1F", fontFamily: mono }}>{t.symbol}</span>
              <span style={{ fontWeight: 900, color: accent, fontFamily: mono }}>{isW ? "+" : ""}${t.pnl}</span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <Badge label={t.direction === "L" ? "LONG" : "SHORT"} color={t.direction === "L" ? GREEN : RED} />
              {t.grade && <Badge label={t.grade} color={gc} />}
              <Badge label={t.session} color={SESSION_COL[t.session] || GOLD} />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "rgba(0,0,0,0.4)" }}>
              <span>{t.date}</span>
              <span>{t.setup}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   COLUMN VISIBILITY MENU
   ══════════════════════════════════════════════════════════ */
const TOGGLABLE_COLUMNS = [
  { key: "date", label: "التاريخ" }, { key: "symbol", label: "الرمز" }, { key: "direction", label: "اتجاه" },
  { key: "pnl", label: "PnL" }, { key: "rr", label: "RR" }, { key: "sl", label: "SL" }, { key: "grade", label: "درجة" },
  { key: "setup", label: "الإعداد" }, { key: "session", label: "الجلسة" }, { key: "mistakes", label: "أخطاء" }, { key: "image", label: "صورة" },
];
function ColumnMenu({ visibleCols, setVisibleCols }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <ToolChip active={open} onClick={() => setOpen(o => !o)} icon={<Icon name="columns" size={13} />}>الأعمدة</ToolChip>
      {open && (
        <div style={{
          position: "absolute", top: "115%", left: 0, zIndex: 50, background: "#FFFFFF", border: "1px solid rgba(0,0,0,0.08)",
          borderRadius: 12, padding: "12px 14px", boxShadow: "0 8px 30px rgba(0,0,0,0.15)", minWidth: 170,
          display: "flex", flexDirection: "column", gap: 8, animation: "popIn .15s ease",
        }}>
          {TOGGLABLE_COLUMNS.map(c => {
            const checked = visibleCols[c.key] !== false;
            return (
              <label key={c.key} onClick={() => setVisibleCols(v => ({ ...v, [c.key]: !checked }))} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 11.5, color: "rgba(0,0,0,0.72)", cursor: "pointer" }}>
                <span style={{
                  width: 15, height: 15, borderRadius: 4, border: `1px solid ${checked ? GOLD : "rgba(0,0,0,0.25)"}`,
                  background: checked ? "rgba(0,122,255,0.25)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                }}>{checked && <Icon name="check" size={10} color={GOLD_LIGHT} />}</span>
                {c.label}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   TABLE VIEW
   ══════════════════════════════════════════════════════════ */
function TradesTable({ rows, sort, setSort, onSelect, hoverImg, setHoverImg, visibleCols, density, suspiciousIds }) {
  const vis = key => visibleCols[key] !== false;
  const pad = density === "compact" ? "5px 10px" : "10px 12px";
  const headPad = density === "compact" ? "7px 10px" : "11px 12px";
  const toggleSort = key => setSort(s => s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" });
  const colCount = 1 + TOGGLABLE_COLUMNS.filter(c => vis(c.key)).length;
  return (
    <div className="responsive-table-wrap" style={{ borderRadius: 14, overflow: "hidden", border: "1px solid rgba(0,0,0,0.07)" }}>
      <div style={{ overflowX: "auto", maxHeight: 520, overflowY: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 880, fontSize: 12 }}>
          <thead>
            <tr style={{ position: "sticky", top: 0, zIndex: 5, background: "#F2F2F7" }}>
              <th style={{ padding: headPad, borderBottom: "1px solid rgba(0,122,255,0.25)", textAlign: "center" }} />
              {vis("date") && <th onClick={() => toggleSort("date")} style={thStyle(sort, "date", headPad)}>التاريخ{sortMark(sort, "date")}</th>}
              {vis("symbol") && <th onClick={() => toggleSort("symbol")} style={thStyle(sort, "symbol", headPad)}>الرمز{sortMark(sort, "symbol")}</th>}
              {vis("direction") && <th onClick={() => toggleSort("direction")} style={thStyle(sort, "direction", headPad)}>اتجاه{sortMark(sort, "direction")}</th>}
              {vis("pnl") && <th onClick={() => toggleSort("pnl")} style={thStyle(sort, "pnl", headPad)}>PnL{sortMark(sort, "pnl")}</th>}
              {vis("rr") && <th onClick={() => toggleSort("rr")} style={thStyle(sort, "rr", headPad)}>RR{sortMark(sort, "rr")}</th>}
              {vis("sl") && <th style={{ ...thStyle(sort, "sl", headPad), cursor: "default" }}>SL</th>}
              {vis("grade") && <th onClick={() => toggleSort("grade")} style={thStyle(sort, "grade", headPad)}>درجة{sortMark(sort, "grade")}</th>}
              {vis("setup") && <th onClick={() => toggleSort("setup")} style={thStyle(sort, "setup", headPad)}>الإعداد{sortMark(sort, "setup")}</th>}
              {vis("session") && <th onClick={() => toggleSort("session")} style={thStyle(sort, "session", headPad)}>الجلسة{sortMark(sort, "session")}</th>}
              {vis("mistakes") && <th onClick={() => toggleSort("mistakes")} style={thStyle(sort, "mistakes", headPad)}>أخطاء{sortMark(sort, "mistakes")}</th>}
              {vis("image") && <th style={{ ...thStyle(sort, "image", headPad), cursor: "default" }}>صورة</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={colCount} style={{ textAlign: "center", padding: 50, color: "rgba(0,0,0,0.25)" }}>لا توجد صفقات ضمن الفلتر الحالي</td></tr>}
            {rows.map(t => {
              const isW = t.pnl >= 0, accent = isW ? GREEN : RED, gc = GC_UI[t.grade] || accent, suspicious = suspiciousIds.has(t.id);
              return (
                <tr key={t.id} onClick={() => onSelect(t)} className="row-hover" style={{
                  borderBottom: "1px solid rgba(0,0,0,0.04)", cursor: "pointer",
                  background: `linear-gradient(90deg, ${accent}0a, transparent 60%)`, position: "relative",
                }}>
                  <td style={{ padding: pad, borderRight: `2.5px solid ${accent}` }} />
                  {vis("date") && <td style={{ padding: pad, color: "rgba(60,60,67,0.6)", whiteSpace: "nowrap" }}>{t.date}</td>}
                  {vis("symbol") && <td style={{ padding: pad, fontWeight: 800, color: "#1D1D1F", fontFamily: mono, whiteSpace: "nowrap" }}>{t.symbol}</td>}
                  {vis("direction") && <td style={{ padding: pad }}><Badge label={t.direction === "L" ? "LONG" : "SHORT"} color={t.direction === "L" ? GREEN : RED} /></td>}
                  {vis("pnl") && (
                    <td style={{ padding: pad, fontWeight: 900, color: accent, fontFamily: mono }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        {isW ? "+" : ""}${t.pnl}
                        {suspicious && <Icon name="flag" size={11} color={AMBER} style={{ filter: `drop-shadow(0 0 3px ${AMBER})` }} />}
                      </span>
                    </td>
                  )}
                  {vis("rr") && <td style={{ padding: pad, color: GOLD_LIGHT, fontFamily: mono }}>{t.rr || 0}:1</td>}
                  {vis("sl") && <td style={{ padding: pad }}>{t.sl ? <Badge label="محمي" color={GREEN} /> : <Badge label="بدون" color={RED} />}</td>}
                  {vis("grade") && <td style={{ padding: pad }}>{t.grade ? <Badge label={t.grade} color={gc} /> : "—"}</td>}
                  {vis("setup") && <td style={{ padding: pad, color: "rgba(60,60,67,0.6)", whiteSpace: "nowrap" }}>{t.setup || "—"}</td>}
                  {vis("session") && <td style={{ padding: pad }}><Badge label={t.session} color={SESSION_COL[t.session] || GOLD} /></td>}
                  {vis("mistakes") && (
                    <td style={{ padding: pad, textAlign: "center" }}>
                      {t.mistakes.length > 0
                        ? <span style={{ display: "inline-flex", width: 20, height: 20, borderRadius: "50%", alignItems: "center", justifyContent: "center", background: `${RED}20`, color: RED, fontWeight: 800, fontSize: 10.5, boxShadow: `0 0 8px ${RED}50` }}>{t.mistakes.length}</span>
                        : <span style={{ color: "rgba(0,0,0,0.2)" }}>0</span>}
                    </td>
                  )}
                  {vis("image") && (
                    <td style={{ padding: pad, textAlign: "center", position: "relative" }}
                      onMouseEnter={() => t.hasImage && setHoverImg(t.id)} onMouseLeave={() => setHoverImg(null)}>
                      {t.hasImage ? <Icon name="image" size={14} color="rgba(0,0,0,0.5)" style={{ display: "inline-block" }} /> : "—"}
                      {hoverImg === t.id && (
                        <div style={{ position: "absolute", bottom: "115%", left: "50%", transform: "translateX(-50%)", zIndex: 30, width: 150 }} onClick={e => e.stopPropagation()}>
                          <ChartThumb t={t} />
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <style>{`.row-hover:hover{background-color:rgba(0,0,0,0.03)}`}</style>
    </div>
  );
}
function thStyle(sort, key, headPad) {
  return {
    padding: headPad, fontSize: 9.5, color: sort.key === key ? GOLD : "rgba(60,60,67,0.5)", fontWeight: 800,
    textTransform: "uppercase", letterSpacing: ".06em", whiteSpace: "nowrap",
    borderBottom: "1px solid rgba(0,122,255,0.25)", textAlign: "right", cursor: "pointer", userSelect: "none",
  };
}
function sortMark(sort, key) { return sort.key === key ? <span style={{ marginRight: 4 }}>{sort.dir === "asc" ? "▲" : "▼"}</span> : null; }

/* ══════════════════════════════════════════════════════════
   PAGINATION (reused for table + gallery)
   ══════════════════════════════════════════════════════════ */
function Pagination({ page, setPage, pageSize, setPageSize, total }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const nums = [];
  for (let p = 1; p <= pages; p++) if (p === 1 || p === pages || Math.abs(p - page) <= 1) nums.push(p);
  const withGaps = [];
  nums.forEach((p, i) => { if (i > 0 && p - nums[i - 1] > 1) withGaps.push("…"); withGaps.push(p); });
  const btn = active => ({
    minWidth: 30, height: 30, borderRadius: 8, border: `1px solid ${active ? "rgba(0,122,255,0.5)" : "rgba(0,0,0,0.08)"}`,
    background: active ? "linear-gradient(135deg,rgba(0,122,255,0.32),rgba(0,122,255,0.14))" : "rgba(0,0,0,0.03)",
    color: active ? GOLD_LIGHT : "rgba(0,0,0,0.5)", fontWeight: 800, fontSize: 12, fontFamily: mono,
    cursor: "pointer", boxShadow: active ? `0 0 10px ${GOLD}40` : "none",
  });
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 11, color: "rgba(0,0,0,0.4)" }}>عرض</span>
        <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }} style={{
          padding: "5px 9px", borderRadius: 8, fontSize: 11.5, fontFamily: mono, background: "rgba(0,0,0,0.03)",
          border: "1px solid rgba(0,0,0,0.08)", color: "rgba(0,0,0,0.7)",
        }}>{[10, 15, 25, 50].map(n => <option key={n} value={n}>{n}</option>)}</select>
        <span style={{ fontSize: 11, color: "rgba(0,0,0,0.4)" }}>لكل صفحة</span>
      </div>
      <div style={{ display: "flex", gap: 5 }}>
        <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} style={{ ...btn(false), opacity: page === 1 ? 0.35 : 1 }}>‹</button>
        {withGaps.map((p, i) => p === "…"
          ? <span key={i} style={{ ...btn(false), border: "none", cursor: "default" }}>…</span>
          : <button key={i} onClick={() => setPage(p)} style={btn(p === page)}>{p}</button>)}
        <button onClick={() => setPage(p => Math.min(pages, p + 1))} disabled={page === pages} style={{ ...btn(false), opacity: page === pages ? 0.35 : 1 }}>›</button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   TRADE DETAIL MODAL
   ══════════════════════════════════════════════════════════ */
function TradeDetailModal({ t, onClose, suspicious }) {
  const { offset, dragging, handlers } = useDragDismiss({ onDismiss: onClose, axis: "y", direction: 1, threshold: 90 });
  if (!t) return null;
  const isW = t.pnl >= 0, accent = isW ? GREEN : RED, gc = GC_UI[t.grade] || accent;
  const dim = Math.max(0, 1 - offset / 400);
  return (
    <div onClick={onClose} className="no-print" style={{
      position: "fixed", inset: 0, background: `rgba(0,0,0,${0.35 * dim})`, zIndex: 100,
      display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
      transition: dragging ? "none" : `background .3s ${EASE_OUT}`,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: "#FFFFFF", borderRadius: 18, padding: "16px 28px 28px", maxWidth: 480, width: "100%",
        maxHeight: "85vh", overflowY: "auto", boxShadow: "0 24px 60px rgba(0,0,0,0.22)",
        transform: `translateY(${offset}px)`,
        transition: dragging ? "none" : `transform .42s ${EASE_OUT}`,
        animation: dragging || offset ? "none" : `sheetIn .42s ${EASE_OUT}`,
        touchAction: "pan-x",
      }}>
        {/* iOS sheet grabber */}
        <div {...handlers} style={{ padding: "2px 0 14px", cursor: "grab", touchAction: "none" }}>
          <div style={{ width: 36, height: 5, borderRadius: 3, background: "rgba(60,60,67,0.2)", margin: "0 auto" }} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 18 }}>
          <GlowIcon icon={<Icon name={isW ? "trendUp" : "trendDown"} size={20} color={accent} />} color={accent} size={48} />
          <div>
            <p style={{ fontSize: 18, fontWeight: 900, color: "#1D1D1F" }}>{t.symbol} <span style={{ color: accent }}>{isW ? "+" : ""}${t.pnl}</span></p>
            <p style={{ fontSize: 11, color: "rgba(0,0,0,0.4)" }}>{t.date} · {t.direction === "L" ? "Long" : "Short"}</p>
          </div>
        </div>
        {suspicious && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 10, background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", marginBottom: 14 }}>
            <Icon name="flag" size={13} color={AMBER} /><span style={{ fontSize: 11, color: AMBER, fontWeight: 700 }}>هذه القيمة تكررت بشكل غير معتاد ضمن سجل الصفقات — راجعها يدوياً.</span>
          </div>
        )}
        {t.hasImage && <div style={{ marginBottom: 16 }}><ChartThumb t={t} /></div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
          {[["RR", t.rr + ":1"], ["الدرجة", t.grade], ["الإعداد", t.setup], ["الجلسة", t.session], ["وقف الخسارة", t.sl || "بدون"], ["الهدف", t.tp || "—"]].map(([l, v]) => (
            <div key={l} style={{ background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "8px 12px" }}>
              <p style={{ fontSize: 13, fontWeight: 800, color: GOLD_LIGHT, fontFamily: mono }}>{v}</p>
              <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.35)" }}>{l}</p>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
          <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>شروط الدخول المحققة: {t.conditions.length}</span>
        </div>
        {t.mistakes.length > 0 && (
          <div style={{ marginTop: 10, padding: "10px 14px", borderRadius: 10, background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)" }}>
            <p style={{ fontSize: 10.5, color: RED, fontWeight: 800, marginBottom: 4, display: "flex", alignItems: "center", gap: 6 }}><Icon name="warning" size={12} color={RED} /> أخطاء مسجّلة</p>
            <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.7)" }}>{t.mistakes.join("، ")}</p>
          </div>
        )}
        <button onClick={onClose} style={{ marginTop: 18, width: "100%", padding: "11px", borderRadius: 10, border: "1px solid rgba(0,0,0,0.12)", background: "transparent", color: "rgba(0,0,0,0.6)", fontWeight: 700, fontSize: 12.5, fontFamily: font, cursor: "pointer" }}>إغلاق</button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   OHM 1.1 OFFICIAL BANK-STYLE PDF REPORT
   ══════════════════════════════════════════════════════════ */
/* ── OHM 1.1 official circular seal (cropped from the real stamp photo) ── */
const OHM_SEAL_IMG = "data:image/png;base64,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";
const OHM_CEO_SIGNATURE = "data:image/png;base64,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";
function OhmSeal({ size = 108 }) {
  return (
    <div style={{
      width: size, height: size, flexShrink: 0, transform: "rotate(-7deg)",
    }}>
      <img src={OHM_SEAL_IMG} alt="OHM 1.1 Official Seal" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
    </div>
  );
}

function BankReportModal({ open, onClose, rows }) {
  if (!open) return null;
  const total = rows.reduce((a, t) => a + t.pnl, 0);
  const wr = rows.length ? Math.round((rows.filter(t => t.pnl > 0).length / rows.length) * 100) : 0;
  const avgRR = rows.length ? (rows.reduce((a, t) => a + t.rr, 0) / rows.length).toFixed(2) : "0.00";
  const noSLCount = rows.filter(t => !t.sl).length;
  const summary = [
    { l: "عدد الصفقات", v: rows.length },
    { l: "صافي الربح", v: (total >= 0 ? "+" : "") + "$" + total.toFixed(0) },
    { l: "نسبة الفوز", v: wr + "%" },
    { l: "متوسط RR", v: avgRR + ":1" },
  ];
  const refNo = "OHM-1.1-" + String(100000 + (rows.length * 137) % 900000);
  const issueDate = new Date().toISOString().slice(0, 10);
  return (
    <div onClick={onClose} className="no-print" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 200, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "30px 16px", overflowY: "auto" }}>
      <div onClick={e => e.stopPropagation()} className="print-area" style={{
        background: "#fbf7ee", color: "#1a1a1a", width: "100%", maxWidth: 760, borderRadius: 3, padding: "48px 54px",
        position: "relative", boxShadow: "0 40px 100px rgba(0,0,0,0.6)", fontFamily: "Georgia, 'Times New Roman', serif",
        border: "1px solid #c9b892", overflow: "hidden",
      }}>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", overflow: "hidden" }}>
          <span style={{ fontSize: 100, fontWeight: 900, color: "rgba(138,109,31,0.06)", transform: "rotate(-30deg)", whiteSpace: "nowrap", letterSpacing: ".05em" }}>OHM · 1.1 · CONFIDENTIAL</span>
        </div>
        <div style={{ position: "relative" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "3px double #1a1a1a", paddingBottom: 16, marginBottom: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 52, height: 52, borderRadius: "50%", border: "2.5px solid #8a6d1f", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'JetBrains Mono',monospace", fontWeight: 900, fontSize: 14, color: "#8a6d1f", flexShrink: 0 }}>OHM</div>
              <div>
                <p style={{ fontSize: 16.5, fontWeight: 900, letterSpacing: ".04em" }}>OHM 1.1 — الهيئة المالية للتداول</p>
                <p style={{ fontSize: 9.5, color: "#5a5a5a", letterSpacing: ".1em", textTransform: "uppercase" }}>Federal Trading Compliance Authority</p>
              </div>
            </div>
            <div style={{ textAlign: "left", fontSize: 9.5, color: "#555", fontFamily: "'JetBrains Mono',monospace", whiteSpace: "nowrap" }}>
              <p>REF: {refNo}</p>
              <p>{issueDate}</p>
            </div>
          </div>

          <h2 style={{ textAlign: "center", fontSize: 19, fontWeight: 900, letterSpacing: ".03em", marginBottom: 4 }}>التقرير الرسمي لتقييم أداء المتداول</h2>
          <p style={{ textAlign: "center", fontSize: 10.5, color: "#666", marginBottom: 24 }}>وثيقة صادرة لأغراض المراجعة الداخلية والامتثال فقط</p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 10, marginBottom: 22 }}>
            {summary.map(s => (
              <div key={s.l} style={{ border: "1px solid #cbb98f", borderRadius: 4, padding: "8px 10px", textAlign: "center", background: "rgba(138,109,31,0.04)" }}>
                <p style={{ fontSize: 15, fontWeight: 900, fontFamily: "'JetBrains Mono',monospace" }}>{s.v}</p>
                <p style={{ fontSize: 8.5, color: "#666", marginTop: 3, textTransform: "uppercase", letterSpacing: ".04em" }}>{s.l}</p>
              </div>
            ))}
          </div>

          {noSLCount > 0 && (
            <div style={{ border: "1px solid #b3241c", background: "rgba(179,36,28,0.06)", borderRadius: 4, padding: "8px 12px", marginBottom: 20, fontSize: 10 }}>
              <b>ملاحظة امتثال:</b> {noSLCount} صفقة نُفّذت بدون وقف خسارة محدد ضمن نطاق هذا التقرير.
            </div>
          )}

          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10, marginBottom: 22 }}>
            <thead><tr style={{ borderBottom: "2px solid #1a1a1a" }}>
              {["#", "التاريخ", "الرمز", "الاتجاه", "PnL", "RR", "الدرجة"].map(h => <th key={h} style={{ padding: "6px 8px", textAlign: "right", fontWeight: 800 }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.slice(0, 25).map((t, i) => (
                <tr key={t.id} style={{ borderBottom: "1px solid #ddd" }}>
                  <td style={{ padding: "5px 8px", fontFamily: "'JetBrains Mono',monospace" }}>{i + 1}</td>
                  <td style={{ padding: "5px 8px" }}>{t.date}</td>
                  <td style={{ padding: "5px 8px", fontWeight: 700 }}>{t.symbol}</td>
                  <td style={{ padding: "5px 8px" }}>{t.direction === "L" ? "Long" : "Short"}</td>
                  <td style={{ padding: "5px 8px", fontWeight: 800, color: t.pnl >= 0 ? "#0a6b3d" : "#a3231c" }}>{t.pnl >= 0 ? "+" : ""}{t.pnl}$</td>
                  <td style={{ padding: "5px 8px" }}>{t.rr}:1</td>
                  <td style={{ padding: "5px 8px" }}>{t.grade || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 25 && <p style={{ fontSize: 9, color: "#888", marginTop: -14, marginBottom: 18 }}>* عرض أول 25 صفقة من أصل {rows.length} صفقة ضمن الفلتر المطبّق — القائمة الكاملة متوفرة بالنسخة الرقمية للنظام.</p>}

          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 36, paddingTop: 18, borderTop: "1px solid #ccc" }}>
            <div style={{ textAlign: "center" }}>
              <img src={OHM_CEO_SIGNATURE} alt="CEO Signature" style={{ width: 150, height: 40, objectFit: "contain", display: "block", margin: "0 auto" }} />
              <div style={{ width: 150, borderBottom: "1px solid #333", height: 6 }} />
              <p style={{ fontSize: 9, color: "#666", marginTop: 6 }}>توقيع المُراجع المعتمد</p>
            </div>
            <OhmSeal size={104} />
          </div>
          <p style={{ fontSize: 7.5, color: "#999", textAlign: "center", marginTop: 26, lineHeight: 1.6 }}>
            هذا التقرير مولَّد آلياً من نظام OHM 1.1 لتحليل بيانات التداول، ولا يُغني عن المراجعة اليدوية عند اتخاذ قرارات مالية جوهرية. جميع الحقوق محفوظة © {new Date().getFullYear()}
          </p>

          <div className="no-print" style={{ display: "flex", gap: 10, marginTop: 22 }}>
            <button onClick={() => window.print()} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "11px", borderRadius: 8, border: "none", cursor: "pointer", background: "#8a6d1f", color: "#fff", fontWeight: 800, fontSize: 12.5, fontFamily: font }}>
              <Icon name="printer" size={14} color="#fff" /> طباعة / حفظ PDF
            </button>
            <button onClick={onClose} style={{ padding: "11px 18px", borderRadius: 8, border: "1px solid #999", cursor: "pointer", background: "transparent", color: "#555", fontWeight: 700, fontSize: 12.5, fontFamily: font }}>إغلاق</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   EXCEL EXPORT
   ══════════════════════════════════════════════════════════ */
function exportExcel(rows) {
  const head = ["#", "التاريخ", "الرمز", "الاتجاه", "PnL", "RR", "SL", "TP", "الدرجة", "الإعداد", "الجلسة", "عدد الأخطاء", "شروط محققة"];
  const esc = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [head.map(esc).join(",")].concat(rows.map((t, i) => [
    i + 1, t.date, t.symbol, t.direction === "L" ? "Long" : "Short", t.pnl, t.rr, t.sl || "بدون", t.tp || "—",
    t.grade, t.setup, t.session, t.mistakes.length, t.conditions.length,
  ].map(esc).join(",")));
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "trades_export.csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ══════════════════════════════════════════════════════════
   MAIN APP
   ══════════════════════════════════════════════════════════ */

function OverviewTab({ trades }) {
  const s = useMemo(() => computeStats(trades), [trades]);
  const arch = useMemo(() => computeArchetype(s), [s]);
  const verdict = useMemo(() => computeVerdict(s), [s]);
  const scoreCol = s.score >= 70 ? GREEN : s.score >= 45 ? AMBER : RED;

  const radarAxes = [
    { label: "نسبة الفوز", value: s.wr, tip: "نسبة الصفقات الرابحة من إجمالي الصفقات" },
    { label: "إدارة المخاطر", value: Math.min(100, (s.avgRR / 3) * 100), tip: "جودة نسبة المخاطرة إلى العائد (RR) بالمتوسط" },
    { label: "الانضباط", value: Math.min(100, (s.avgConditions / 24) * 100), tip: "مدى الالتزام بشروط خطة الدخول قبل تنفيذ الصفقة" },
    { label: "الاستقرار", value: Math.max(0, 100 - s.maxDrawdownPct), tip: "مدى ثبات المنحنى البياني وتجنّب التراجعات الحادة" },
    { label: "ضبط المخاطر", value: Math.max(0, 100 - Math.round((s.noSL / s.count) * 100)), tip: "نسبة الصفقات المحمية بوقف خسارة محدد مسبقاً" },
  ];

  return (
    <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        {/* ── Risk banner ── */}
        {s.riskFlags[0] && (
          <div style={{
            display: "flex", alignItems: "center", gap: 10, padding: "11px 18px", borderRadius: 14,
            background: s.riskFlags[0].level === "high" ? "rgba(239,68,68,0.08)" : s.riskFlags[0].level === "medium" ? "rgba(245,158,11,0.08)" : "rgba(16,185,129,0.06)",
            border: `1px solid ${s.riskFlags[0].level === "high" ? "rgba(239,68,68,0.25)" : s.riskFlags[0].level === "medium" ? "rgba(245,158,11,0.25)" : "rgba(16,185,129,0.2)"}`,
          }}>
            <span style={{ fontSize: 16 }}>{s.riskFlags[0].icon}</span>
            <p style={{ fontSize: 12.5, color: "rgba(0,0,0,0.8)", fontWeight: 600, flex: 1 }}>{s.riskFlags[0].text}</p>
            {s.riskFlags.length > 1 && <span style={{ fontSize: 11, color: "rgba(0,0,0,0.35)", fontWeight: 700 }}>+{s.riskFlags.length - 1} تحذير آخر</span>}
          </div>
        )}

        {/* ── HERO: score + kpis ── */}
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <div style={{
            display: "flex", alignItems: "center", gap: 18, background: "rgba(0,122,255,0.06)",
            border: "1px solid rgba(0,122,255,0.18)", borderRadius: 20, padding: "18px 24px", flex: "0 0 auto",
          }}>
            <ScoreRing score={s.score} />
            <div>
              <p style={{ fontSize: 10.5, color: "rgba(0,122,255,0.8)", fontWeight: 700, letterSpacing: ".08em" }}>SCORE العام للمتداول</p>
              <p style={{ fontSize: 13, color: "rgba(0,0,0,0.55)", marginTop: 6, maxWidth: 210, lineHeight: 1.5 }}>
                {s.score >= 70 ? "أداء منضبط ومستقر — الحفاظ على الاتساق هو الأولوية." : s.score >= 45 ? "أداء متوسط بحاجة لضبط دقيق في نقاط محددة." : "يحتاج مراجعة جذرية للخطة قبل زيادة المخاطرة."}
              </p>
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, flex: 1, flexWrap: "wrap" }}>
            <KpiChip icon={<Icon name="dollarSign" size={13} color={GOLD_LIGHT} />} label="صافي الربح" value={(s.total >= 0 ? "+" : "") + "$" + s.total.toFixed(0)} color={s.total >= 0 ? GREEN : RED} sub={s.count + " صفقة"} />
            <KpiChip icon={<Icon name="target" size={13} color={GOLD_LIGHT} />} label="نسبة الفوز" value={s.wr + "%"} color={s.wr >= 60 ? GREEN : s.wr >= 40 ? AMBER : RED} sub={Math.round(s.wr * s.count / 100) + " فوز"} />
            <KpiChip icon={<Icon name="zap" size={13} color={GOLD_LIGHT} />} label="Profit Factor" value={s.profitFactor.toFixed(2)} color={GOLD_LIGHT} sub={"RR " + s.avgRR.toFixed(1)} />
            <KpiChip icon={<Icon name="trendDown" size={13} color={GOLD_LIGHT} />} label="أقصى تراجع" value={s.maxDrawdownPct + "%"} color={s.maxDrawdownPct >= 20 ? RED : AMBER} sub={"$" + s.maxDD.toFixed(0)} />
          </div>
        </div>

        {/* ── Equity + Radar ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 16 }}>
          <Panel glow={GOLD}>
            <PanelHead icon={<Icon name="trendUp" size={15} color={GOLD} />} title="منحنى الأرباح التراكمي" info="يوضح تراكم الأرباح والخسائر بمرور الوقت. اسحب المؤشر فوق الرسم لرؤية القيمة عند أي تاريخ — الانحدارات الحادة تكشف فترات التراجع." />
            <EquityChart data={s.equityCurve} />
          </Panel>
          <Panel glow={GOLD}>
            <PanelHead icon={<Icon name="activity" size={15} color={GOLD} />} title="بصمة الأداء" info="خمسة أبعاد تلخص سلوك المتداول: نسبة الفوز، جودة إدارة المخاطر، الانضباط بخطة الدخول، استقرار المنحنى، وضبط وقف الخسارة. اضغط على أي نقطة لتفاصيلها." />
            <RadarChart axes={radarAxes} />
          </Panel>
        </div>

        {/* ── Economics + R-multiple ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel>
            <PanelHead icon={<Icon name="sliders" size={15} color={GOLD} />} title="اقتصاديات الربح والخسارة" info="يقارن متوسط وأكبر صفقة رابحة بمقابلها الخاسر. كلما كان العمود الأخضر أطول من الأحمر، كانت الصفقات الرابحة تعوّض الخاسرة بكفاءة أكبر." />
            <EconomicsChart s={s} />
          </Panel>
          <Panel>
            <PanelHead icon={<Icon name="target" size={15} color={GOLD} />} title="توزيع المخاطرة إلى العائد" info="يصنّف كل الصفقات حسب نسبة R المحققة. تركّز الصفقات في فئة 2R+ يدل على أهداف ربح مدروسة، لا مجرد صفقات عشوائية." />
            <RMultipleBar r={s.rMultiples} />
          </Panel>
        </div>

        {/* ── Behavioral: heatmap + explorer ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 16 }}>
          <Panel>
            <PanelHead icon={<Icon name="calendar" size={15} color={GOLD} />} title="خريطة الأداء: الجلسة × اليوم" info="تكشف هذه الخريطة أي مزيج من (جلسة التداول + يوم الأسبوع) يحقق أفضل أو أسوأ نتيجة — مفيدة لتحديد أوقات التداول الأمثل وتجنّب الأوقات الضعيفة." />
            <SessionDayHeatmap matrix={s.matrix} DOW={s.DOW} sessions={s.sessions} />
          </Panel>
          <Panel>
            <PanelHead icon={<Icon name="search" size={15} color={GOLD} />} title="مستكشف الأداء" info="بدّل بين الأداء حسب الرمز أو حسب إعداد الدخول لمعرفة أين تتركّز الأرباح والخسائر فعلياً." />
            <PerformanceExplorer symbolStats={s.symbolStats} setupStats={s.setupStats} />
          </Panel>
        </div>

        {/* ── Streaks + best/worst ── */}
        <div style={{ display: "grid", gridTemplateColumns: ".9fr .9fr .9fr", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Panel glow={GOLD_LIGHT}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Icon name="award" size={24} color={GOLD_LIGHT} />
                <div><p style={{ fontSize: 20, fontWeight: 900, color: GOLD_LIGHT, fontFamily: mono }}>{s.winStreak}</p><p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>أطول سلسلة فوز</p></div>
              </div>
            </Panel>
            <Panel glow={RED}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Icon name="x" size={24} color={RED} />
                <div><p style={{ fontSize: 20, fontWeight: 900, color: RED, fontFamily: mono }}>{s.lossStreak}</p><p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>أطول سلسلة خسارة</p></div>
              </div>
            </Panel>
          </div>
          <Panel glow={GREEN}>
            <p style={{ fontSize: 9.5, color: GREEN, fontWeight: 700, letterSpacing: ".06em", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}><Icon name="award" size={11} color={GREEN} /> BEST DAY</p>
            <p style={{ fontSize: 22, fontWeight: 900, color: GREEN, fontFamily: mono }}>+${s.bestDay?.pnl.toFixed(0)}</p>
            <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.3)", marginTop: 4 }}>{s.bestDay?.date} · {s.bestDay?.symbol}</p>
          </Panel>
          <Panel glow={RED}>
            <p style={{ fontSize: 9.5, color: RED, fontWeight: 700, letterSpacing: ".06em", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}><Icon name="trendDown" size={11} color={RED} /> WORST DAY</p>
            <p style={{ fontSize: 22, fontWeight: 900, color: RED, fontFamily: mono }}>${s.worstDay?.pnl.toFixed(0)}</p>
            <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.3)", marginTop: 4 }}>{s.worstDay?.date} · {s.worstDay?.symbol}</p>
          </Panel>
        </div>

        {/* ── Long / Short ── */}
        <Panel>
          <PanelHead icon="↕️" title="الأداء: شراء مقابل بيع" info="يقارن حجم ونتيجة صفقات الشراء (Long) بصفقات البيع (Short). فرق كبير في الحجم أو النتيجة قد يدل على تحيّز اتجاهي يستحق الانتباه." />
          <LongShortSplit ls={s.longShort} />
        </Panel>

        {/* ── Grade donut + Consistency gauge ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel>
            <PanelHead icon={<Icon name="clipboard" size={15} color={GOLD} />} title="توزيع الدرجات (Grades)" info="تصنيف كل صفقة بدرجة جودة تنفيذ من A+ إلى F. تركّز الصفقات بالدرجات العليا يدل على التزام حقيقي بمعايير الدخول، لا مجرد نتيجة ربح عشوائية." />
            <GradeDonut gradeMap={s.gradeMap} />
          </Panel>
          <Panel glow={PURPLE}>
            <PanelHead icon="⏳" title="ثبات الأداء عبر الزمن" info="يقارن نسبة الفوز في النصف الأول من فترة التداول بالنصف الثاني. الهدف تحسّن أو استقرار النسبة — تراجعها إشارة على إرهاق أو انحراف عن الخطة." />
            <ConsistencyGauge wrFirst={s.wrFirst} wrSecond={s.wrSecond} />
          </Panel>
        </div>

        {/* ── Discipline trend + SL protection trend ── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={GOLD_LIGHT}>
            <PanelHead icon={<Icon name="clipboard" size={15} color={GOLD_LIGHT} />} title="اتجاه الانضباط أسبوعياً" info="متوسط عدد شروط خطة الدخول المحققة أسبوعياً، كنسبة من الحد الأقصى. الاتجاه الصاعد يعني التزام متزايد بالخطة، لا مجرد دخول انطباعي." />
            <WeeklyTrendChart rows={s.weeklyDiscipline} color={GOLD_LIGHT} threshold={70} />
          </Panel>
          <Panel glow={GREEN}>
            <PanelHead icon={<Icon name="shield" size={15} color={GREEN} />} title="نسبة الحماية بوقف الخسارة" info="النسبة الأسبوعية للصفقات التي دخلت بوقف خسارة محدد مسبقاً. أي انخفاض ملحوظ هو مؤشر إنذار مبكر على تراخي إدارة المخاطر." />
            <WeeklyTrendChart rows={s.weeklySL} color={GREEN} threshold={90} />
          </Panel>
        </div>

        {/* ── Trade size over time ── */}
        <Panel>
          <PanelHead icon={<Icon name="package" size={15} color={GOLD} />} title="حجم الصفقة (Lot Size) عبر الزمن" info="يعرض حجم كل صفقة بترتيبها الزمني مقابل الخط المتقطع لمتوسط الحجم. الأعمدة الأعلى بوضوح من المتوسط (كهرمانية) تستحق مراجعة — هل زيادة الحجم كانت مبرَّرة أم اندفاعية؟" />
          <TradeSizeChart lotSeries={s.lotSeries} avgLot={s.avgLot} />
        </Panel>

        {/* ══════ الأفكار المميزة ══════ */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em", display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="zap" size={11} color={GOLD_LIGHT} /> ما يميّزنا</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <Panel glow={arch.color}>
          <SectionHead icon={arch.icon} color={arch.color} title="بصمة المتداول (Trader DNA)" subtitle="تصنيف سلوكي تلقائي بناءً على مزيج كامل من مقاييس الأداء"
            info="نحلل نسبة الفوز، جودة المخاطرة إلى العائد، الانضباط، والتراجعات معاً لنصنّف نمط المتداول لا مجرد رصد أرقامه منفصلة." />
          {s.count >= MIN_TRADES_ADVANCED ? <ArchetypeBadge arch={arch} /> : <InsufficientData current={s.count} label="تصنيف نمط المتداول يحتاج عيّنة أكبر ليكون موثوقاً" />}
        </Panel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={GREEN}>
            <SectionHead icon={<Icon name="award" size={18} color={GREEN} />} color={GREEN} title="الترتيب بين المتداولين" subtitle="أين يقف هذا المتداول مقارنة بزملائه على المنصة"
              info="مقارنة نسبية (Percentile) مع عيّنة من متداولي المنصة — تفيد الأدمن باتخاذ قرارات كتمويل أو ترقية حساب بموضوعية." />
            {s.count >= MIN_TRADES_ADVANCED ? <PeerPercentile s={s} /> : <InsufficientData current={s.count} label="مقارنة موثوقة بالمتداولين التانيين تحتاج عيّنة أكبر" />}
          </Panel>
          <Panel glow={s.maxDrawdownPct >= 20 ? RED : GREEN}>
            <SectionHead icon={<Icon name="activity" size={18} color={s.maxDrawdownPct >= 20 ? RED : GREEN} />} color={s.maxDrawdownPct >= 20 ? RED : GREEN} title="نبض المخاطرة" subtitle="مؤشر حي يجمع كل عوامل الخطر في رقم واحد"
              info="يدمج التراجع الأقصى، نسبة الصفقات بدون وقف خسارة، وطول سلسلة الخسارة في مؤشر واحد سهل المتابعة أسبوعياً." />
            <RiskPulseCard s={s} />
          </Panel>
        </div>

        <Panel glow={GOLD}>
          <SectionHead icon={<Icon name="file" size={18} color={GOLD} />} color={GOLD} title="قصة منحنى الأرباح" subtitle="نفس المنحنى، لكن بمحطاته المفصلية معلَّمة تلقائياً"
            info="بدل قراءة خط مجرّد، اضغط على أي دبّوس لترى ماذا حدث في تلك اللحظة بالضبط — القمة، أعمق تراجع، والوضع الحالي." />
          <EquityStoryChart data={s.equityCurve} />
        </Panel>

        {/* زخم الثقة نُقل مفهومه لتاب Psychology (بصمة السلوك بعد الفوز/الخسارة) لتفادي التكرار */}

        {/* ══════ أدوات القرار والحماية ══════ */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em", display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="shield" size={11} color={GOLD_LIGHT} /> أدوات القرار والحماية</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <Panel glow={VERDICT_META[verdict.verdict].color}>
          <SectionHead icon={VERDICT_META[verdict.verdict].icon} color={VERDICT_META[verdict.verdict].color} shape="seal"
            alert={verdict.verdict !== "approve"} title="محرك قرار التأهيل" subtitle="قواعد صريحة وقابلة للتدقيق — لا تخمين"
            info="مجموعة قواعد ثابتة (تراجع أقصى، Profit Factor، حماية بوقف الخسارة...) تُحسب تلقائياً لتصدر قراراً واضحاً بدل ترك التفسير مفتوحاً." />
          <VerdictEngineCard s={s} />
        </Panel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={AMBER}>
            <SectionHead icon={<Icon name="shield" size={18} color={AMBER} />} color={AMBER} shape="shield" title="كاشف الثقة والشذوذ" subtitle="رصد أنماط غير طبيعية في التنفيذ"
              info="يفحص تكرار نتائج مطابقة بشكل غير معتاد، تكبير حجم يشبه المارتينغال بعد الخسائر، وأيام تداول مكثّف — مؤشرات مبكرة على سلوك مقلق." />
            <TrustAnomalyCard sorted={s.sorted} />
          </Panel>
          <Panel glow={arch.color}>
            <SectionHead icon={<Icon name="barChart" size={18} color={arch.color} />} color={arch.color} shape="hex" title="ارتباط الأنماط التاريخية" subtitle="ماذا حدث مع متداولين مشابهين سابقاً"
              info="نربط نمط هذا المتداول بسجل نجاح تاريخي لأنماط مشابهة على المنصة، فنحوّل بيانات كل المتداولين لأداة تنبؤ لا مجرد عرض فردي." />
            <CohortCorrelation arch={arch} />
          </Panel>
        </div>

        <Panel glow={PURPLE}>
          <SectionHead icon={<Icon name="compass" size={18} color={PURPLE} />} color={PURPLE} shape="hex" title="مخروط التوقع الاحتمالي" subtitle="إسقاط مسار الحساب لأقرب 25 صفقة بثقة 80%"
            info="بدل الاكتفاء بعرض الماضي، نسقط مدى محتمل للأداء القادم بناءً على تقلّب النتائج الحالي — يساعد بتحديد سقف تمويل واقعي." />
          <ForecastCone equityCurve={s.equityCurve} sorted={s.sorted} />
        </Panel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={RED}>
            <SectionHead icon={<Icon name="clipboard" size={18} color={RED} />} color={RED} title="سجل مخالفات الالتزام" subtitle="دليل زمني قابل للتدقيق، لا نسبة عامة فقط"
              info="كل مخالفة مسجّلة بتاريخها ونوعها بالتحديد — صفقة بدون وقف خسارة، أو خطأ سلوكي موثّق — بدل الاكتفاء بنسبة مجمّعة غير قابلة للتتبع." />
            <ComplianceAudit sorted={s.sorted} />
          </Panel>
          <Panel glow={GOLD}>
            <SectionHead icon={<Icon name="file" size={18} color={GOLD} />} color={GOLD} title="تصدير تقرير الحالة" subtitle="ملخص جاهز بضغطة واحدة للجنة القرار"
              info="يجمع القرار النهائي والمقاييس الحرجة ونمط المتداول بمستند منسّق جاهز للطباعة أو الحفظ كـ PDF مباشرة." />
            <CaseStudyExport s={s} arch={arch} verdict={verdict} />
          </Panel>
        </div>

        {/* ══════ تحليل سلوكي متقدم ══════ */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em", display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="trendUp" size={11} color={GOLD_LIGHT} /> تحليل سلوكي متقدم</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={AMBER}>
            <SectionHead icon={<Icon name="battery" size={18} color={AMBER} />} color={AMBER} title="مؤشر الإرهاق التداولي" subtitle="هل جودة القرار تنخفض مع كثرة الصفقات باليوم؟"
              info="يقارن نسبة الفوز حسب ترتيب الصفقة ضمن نفس اليوم — يكشف متى يجب التوقف، لا فقط كيف كان الأداء العام." />
            <FatigueIndex sorted={s.sorted} />
          </Panel>
          <Panel glow={RED}>
            <SectionHead icon={<Icon name="alertTriangle" size={18} color={RED} />} color={RED} title="خط التوقف الذهبي" subtitle="حد توقف محسوب من بياناتك الفعلية، لا نصيحة عامة"
              info="يحسب نسبة فوز الصفقة التالية بعد تجاوز كل عتبة خسارة يومية معينة، ليقترح نقطة توقف مبنية فعلياً على سلوكك التاريخي." />
            <StopTradingTrigger sorted={s.sorted} />
          </Panel>
        </div>

        <Panel glow="#007AFF">
          <SectionHead icon={<Icon name="shuffle" size={18} color="#007AFF" />} color="#007AFF" title="ترتيب العوامل الأكثر تأثيراً" subtitle="أي عامل يتحكم فعلياً بنتيجتك؟"
            info="يقارن مدى تباعد النتائج بين أفضل وأسوأ فئة ضمن كل عامل (الإعداد، الرمز، الجلسة، اليوم) — يرتّب أولويات التحسين بدل التخمين." />
          <ImpactRanking s={s} />
        </Panel>

        {/* ══════ تنبؤ واستباق ══════ */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em", display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="compass" size={11} color={GOLD_LIGHT} /> تنبؤ واستباق</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <Panel glow={AMBER}>
          <SectionHead icon={<Icon name="activity" size={18} color={AMBER} />} color={AMBER} title="تنبيهات استباقية ذكية" subtitle="نظام إنذار حي، لا مجرد تقرير بعد فوات الأوان"
            info="تُحسب هذه التنبيهات لحظياً من أحدث الصفقات — إشارات مبكرة قبل أن تتحوّل لمشكلة فعلية بالحساب." />
          <SmartAlertsBar s={s} />
        </Panel>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <Panel glow={GOLD_LIGHT}>
            <SectionHead icon={<Icon name="award" size={18} color={GOLD_LIGHT} />} color={GOLD_LIGHT} title="أفضل نسخة من نفسك" subtitle="مقارنة بأفضل فترة له شخصياً، لا بمتداولين آخرين"
              info="أكثر واقعية وتحفيزاً من المقارنة بالآخرين — يقيس تقدّم المتداول تجاه سقفه الشخصي المُثبت مسبقاً." />
            <BestSelfGauge sorted={s.sorted} />
          </Panel>
          <Panel glow={PURPLE}>
            <SectionHead icon={<Icon name="search" size={18} color={PURPLE} />} color={PURPLE} title="محاكاة تكبير الحساب" subtitle="كيف سيبدو الأداء والمخاطر لو كبر رأس المال؟"
              info="يُسقط نفس نمط الأداء الحالي على حجم حساب أكبر — أداة مباشرة لقرار زيادة التمويل بدل التخمين." />
            <AccountScaling s={s} />
          </Panel>
        </div>

        {/* ══════ تفاعل وتحفيز ══════ */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em", display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="award" size={11} color={GOLD_LIGHT} /> تفاعل وتحفيز</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <Panel glow={GOLD}>
          <SectionHead icon={<Icon name="brain" size={18} color={GOLD} />} color={GOLD} title="ملاحظة المدرّب الأسبوعية" subtitle="ملخّص مولَّد تلقائياً بأسلوب مدرّب حقيقي"
            info="نولّد فقرة تحليلية أسبوعياً تربط أهم التغيّرات ببعضها بلغة بشرية مباشرة، بدل ترك الأدمن يقرأ كل رقم لحاله." />
          <CoachNote s={s} arch={arch} />
        </Panel>

        <Panel glow={GOLD_LIGHT}>
          <SectionHead icon={<Icon name="award" size={18} color={GOLD_LIGHT} />} color={GOLD_LIGHT} title="أوسمة الانضباط" subtitle="تحفيز إيجابي يوازن كل أدوات التحذير"
            info="شارات تُكتسب تلقائياً عند تحقيق سلوك منضبط فعلي — توازن نفسي بين لغة التحذير المستمرة ولغة الإنجاز." />
          <BadgeGrid s={s} />
        </Panel>

        {/* ── Recent activity ── */}
        <Panel>
          <PanelHead icon={<Icon name="activity" size={15} color={GOLD} />} title="آخر النشاطات" />
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {[...s.sorted].reverse().slice(0, 6).map((t, i) => (
              <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, paddingBottom: 8, borderBottom: i < 5 ? "1px solid rgba(0,0,0,0.05)" : "none" }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: t.pnl >= 0 ? GREEN : RED, boxShadow: `0 0 6px ${t.pnl >= 0 ? GREEN : RED}` }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 12.5, fontWeight: 700, color: "#1D1D1F" }}>{t.symbol} <span style={{ color: "rgba(0,0,0,0.35)", fontWeight: 500 }}>· {t.direction === "L" ? "Long" : "Short"}</span></p>
                  <p style={{ fontSize: 10, color: "rgba(0,0,0,0.3)" }}>{t.date} · {t.setup}</p>
                </div>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: t.pnl >= 0 ? GREEN : RED, fontFamily: mono }}>{t.pnl >= 0 ? "+" : ""}${t.pnl.toFixed(0)}</span>
              </div>
            ))}
          </div>
        </Panel>

      </div>
  );
}

function TradesTab({ trades }) {
  const suspiciousIds = useMemo(() => computeSuspiciousIds(trades), [trades]);
  const maxDate = trades[0]?.date;

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState({ key: "date", dir: "desc" });
  const [view, setView] = useState("table");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [galleryPage, setGalleryPage] = useState(1);
  const [galleryPageSize, setGalleryPageSize] = useState(12);
  const [selected, setSelected] = useState(null);
  const [hoverImg, setHoverImg] = useState(null);
  const [visibleCols, setVisibleCols] = useState({});
  const [density, setDensity] = useState("comfortable");
  const [showReport, setShowReport] = useState(false);

  const meta = useMemo(() => ({
    sessions: [...new Set(trades.map(t => t.session))],
    setups: [...new Set(trades.map(t => t.setup))],
    grades: [...new Set(trades.map(t => t.grade))].sort(),
  }), [trades]);

  const filtered = useMemo(() => {
    let rows = trades.filter(t => {
      if (filters.search && !(t.symbol.includes(filters.search.toUpperCase()) || t.setup.includes(filters.search))) return false;
      if (filters.direction !== "all" && t.direction !== filters.direction) return false;
      if (filters.session !== "all" && t.session !== filters.session) return false;
      if (filters.setup !== "all" && t.setup !== filters.setup) return false;
      if (filters.grade !== "all" && t.grade !== filters.grade) return false;
      if (filters.mistakesOnly && t.mistakes.length === 0) return false;
      if (filters.noSLOnly && t.sl) return false;
      if (filters.dateFrom && t.date < filters.dateFrom) return false;
      if (filters.dateTo && t.date > filters.dateTo) return false;
      return true;
    });
    rows = [...rows].sort((a, b) => {
      const { key, dir } = sort;
      let av = a[key], bv = b[key];
      if (key === "mistakes") { av = a.mistakes.length; bv = b.mistakes.length; }
      if (typeof av === "string") return dir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      return dir === "asc" ? av - bv : bv - av;
    });
    return rows;
  }, [trades, filters, sort]);

  useEffect(() => { setPage(1); setGalleryPage(1); }, [filters, sort]);
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const galleryFiltered = filtered.filter(t => t.hasImage);
  const galleryRows = galleryFiltered.slice((galleryPage - 1) * galleryPageSize, galleryPage * galleryPageSize);

  return (
    <>
      <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <GlowIcon icon={<Icon name="file" size={19} color={GOLD} />} color={GOLD} size={44} />
            <div>
              <p style={{ fontSize: 18, fontWeight: 900 }}>سجل الصفقات</p>
              <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.4)" }}>{trades.length} صفقة إجمالاً — اضغط أي صف لعرض التفاصيل الكاملة</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <ToolChip onClick={() => exportExcel(filtered)} icon={<Icon name="download" size={13} />}>تصدير Excel</ToolChip>
            <ToolChip onClick={() => setShowReport(true)} icon={<Icon name="shield" size={13} />}>تقرير OHM 1.1 الرسمي</ToolChip>
          </div>
        </div>

        <div style={{ background: "linear-gradient(160deg,#181209,#100b04)", border: "1px solid rgba(0,0,0,0.07)", borderRadius: 18, padding: "18px 20px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
            <p style={{ fontSize: 12.5, fontWeight: 800, color: "#1D1D1F", display: "flex", alignItems: "center", gap: 7 }}><Icon name="search" size={13} color={GOLD} /> تصفية وبحث</p>
            <InfoDot text="فلترة فورية على كل الصفقات — تقدر تجمع أكثر من فلتر مع بعض، مثلاً كل صفقات Long بجلسة لندن فيها خطأ ضمن فترة زمنية محددة." />
          </div>
          <FilterBar filters={filters} setFilters={setFilters} meta={meta} maxDate={maxDate} />
        </div>

        <SummaryStrip rows={filtered} />

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[["table", "list", "جدول"], ["gallery", "grid", "معرض الأدلة"]].map(([k, ic, l]) => (
              <button key={k} onClick={() => setView(k)} style={{
                padding: "8px 16px", borderRadius: 10, cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: font,
                display: "inline-flex", alignItems: "center", gap: 7,
                border: `1px solid ${view === k ? "rgba(0,122,255,0.5)" : "rgba(0,0,0,0.08)"}`,
                background: view === k ? "linear-gradient(135deg,rgba(0,122,255,0.28),rgba(0,122,255,0.12))" : "rgba(0,0,0,0.03)",
                color: view === k ? GOLD_LIGHT : "rgba(0,0,0,0.45)", boxShadow: view === k ? `0 0 12px ${GOLD}35` : "none",
              }}><Icon name={ic} size={13} />{l}</button>
            ))}
            {view === "table" && (
              <>
                <ColumnMenu visibleCols={visibleCols} setVisibleCols={setVisibleCols} />
                <div style={{ display: "flex", gap: 4 }}>
                  {[["comfortable", "مريح"], ["compact", "مضغوط"]].map(([k, l]) => (
                    <button key={k} onClick={() => setDensity(k)} style={{
                      padding: "8px 12px", borderRadius: 10, fontSize: 11, fontWeight: 700, cursor: "pointer", fontFamily: font,
                      border: `1px solid ${density === k ? "rgba(0,122,255,0.5)" : "rgba(0,0,0,0.08)"}`,
                      background: density === k ? "rgba(0,122,255,0.16)" : "rgba(0,0,0,0.03)",
                      color: density === k ? GOLD_LIGHT : "rgba(0,0,0,0.4)",
                    }}>{l}</button>
                  ))}
                </div>
              </>
            )}
          </div>
          {view === "table" && <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.3)" }}>اضغط أي عمود للترتيب حسبه</span>}
        </div>

        {view === "table" ? (
          <>
            <TradesTable rows={pageRows} sort={sort} setSort={setSort} onSelect={setSelected} hoverImg={hoverImg} setHoverImg={setHoverImg} visibleCols={visibleCols} density={density} suspiciousIds={suspiciousIds} />
            <MobileCards rows={pageRows} onSelect={setSelected} />
            <Pagination page={page} setPage={setPage} pageSize={pageSize} setPageSize={setPageSize} total={filtered.length} />
          </>
        ) : (
          <>
            <GalleryView rows={galleryRows} onSelect={setSelected} />
            <Pagination page={galleryPage} setPage={setGalleryPage} pageSize={galleryPageSize} setPageSize={setGalleryPageSize} total={galleryFiltered.length} />
          </>
        )}

      </div>

      <TradeDetailModal t={selected} onClose={() => setSelected(null)} suspicious={selected ? suspiciousIds.has(selected.id) : false} />
      <BankReportModal open={showReport} onClose={() => setShowReport(false)} rows={filtered} />
    </>
  );
}

/* ══════════════════════════════════════════════════════════
   ANALYSIS TAB — statistical deep-dive tools
   ══════════════════════════════════════════════════════════ */
/* ══════════════════════════════════════════════════════════
   MOCK DATA
   ══════════════════════════════════════════════════════════ */

/* ══════════════════════════════════════════════════════════
   THEME
   ══════════════════════════════════════════════════════════ */






/* ══════════════════════════════════════════════════════════
   STATS ENGINE
   ══════════════════════════════════════════════════════════ */
function median(arr) { const s = [...arr].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

function breakdown(trades, keyFn) {
  const map = {};
  trades.forEach(t => { const k = keyFn(t); if (!map[k]) map[k] = { count: 0, wins: 0, pnl: 0 }; map[k].count++; if (t.pnl > 0) map[k].wins++; map[k].pnl += t.pnl; });
  return Object.entries(map).map(([k, v]) => ({ key: k, count: v.count, wr: Math.round(v.wins / v.count * 100), pnl: v.pnl })).sort((a, b) => b.pnl - a.pnl);
}

function computeAnalysis(trades) {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  const wins = trades.filter(t => t.pnl > 0), losses = trades.filter(t => t.pnl < 0);
  const wr = Math.round(wins.length / trades.length * 100);
  const total = trades.reduce((a, t) => a + t.pnl, 0);
  const winTotal = wins.reduce((a, t) => a + t.pnl, 0);
  const lossTotal = Math.abs(losses.reduce((a, t) => a + t.pnl, 0)) || 1;
  const profitFactor = winTotal / lossTotal;
  const avgRR = trades.reduce((a, t) => a + t.rr, 0) / trades.length;
  const avgLot = trades.reduce((a, t) => a + parseFloat(t.lotSize), 0) / trades.length;
  const mistakeRate = Math.round(trades.filter(t => t.mistakes.length > 0).length / trades.length * 100);
  const noSL = trades.filter(t => !t.sl).length;

  let cum = 0; const equityCurve = sorted.map(t => { cum += t.pnl; return { date: t.date, cum }; });
  let peak = 0, maxDD = 0;
  equityCurve.forEach(p => { peak = Math.max(peak, p.cum); maxDD = Math.max(maxDD, peak - p.cum); });
  const maxDrawdownPct = peak > 0 ? Math.round(maxDD / peak * 100) : 0;

  const monthMap = {};
  sorted.forEach(t => { const m = t.date.slice(0, 7); if (!monthMap[m]) monthMap[m] = { pnl: 0, n: 0 }; monthMap[m].pnl += t.pnl; monthMap[m].n++; });
  const monthly = Object.entries(monthMap).sort((a, b) => a[0].localeCompare(b[0])).map(([m, d]) => ({ month: m, pnl: d.pnl, n: d.n }));

  const setupStats = breakdown(trades, t => t.setup);
  const symbolStats = breakdown(trades, t => t.symbol);
  const sessionStats = breakdown(trades, t => t.session);

  return { wr, total, profitFactor, avgRR, avgLot, mistakeRate, noSL, count: trades.length, equityCurve, maxDrawdownPct, monthly, setupStats, symbolStats, sessionStats, sorted };
}

/* ── Blind spot detector ── */
function computeBlindSpots(trades) {
  const DOW = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
  const combos = {};
  trades.forEach(t => {
    const day = DOW[new Date(t.date).getDay()];
    [`${t.symbol} × ${t.session}`, `${t.setup} × ${day}`, `${t.setup} × ${t.session}`].forEach(k => {
      if (!combos[k]) combos[k] = { pnl: 0, n: 0 };
      combos[k].pnl += t.pnl; combos[k].n++;
    });
  });
  const rows = Object.entries(combos).map(([k, v]) => ({ key: k, avg: v.pnl / v.n, n: v.n }));
  const overallAvgAbs = rows.reduce((a, r) => a + Math.abs(r.avg), 0) / (rows.length || 1) || 1;
  return rows.filter(r => r.n >= 2 && r.n <= 7 && Math.abs(r.avg) > overallAvgAbs * 1.7)
    .sort((a, b) => Math.abs(b.avg) - Math.abs(a.avg)).slice(0, 5);
}

/* ── Kelly-based sizing engine ── */
function computeKelly(setupStats, trades) {
  const rows = setupStats.map(s => {
    const rs = trades.filter(t => t.setup === s.key);
    const wins = rs.filter(t => t.pnl > 0), losses = rs.filter(t => t.pnl < 0);
    const p = wins.length / rs.length;
    const avgWin = wins.length ? wins.reduce((a, t) => a + t.pnl, 0) / wins.length : 0;
    const avgLoss = losses.length ? Math.abs(losses.reduce((a, t) => a + t.pnl, 0) / losses.length) : 1;
    const b = avgLoss ? avgWin / avgLoss : 0;
    let kelly = b > 0 ? p - (1 - p) / b : 0;
    kelly = Math.max(0.02, Math.min(kelly, 0.5));
    const actualAvgLot = rs.reduce((a, t) => a + parseFloat(t.lotSize), 0) / rs.length;
    return { setup: s.key, winRate: Math.round(p * 100), kelly, actualAvgLot, n: rs.length };
  });
  const maxKelly = Math.max(...rows.map(r => r.kelly), 0.01);
  const maxLot = Math.max(...rows.map(r => r.actualAvgLot), 0.01);
  return rows.map(r => ({ ...r, recRel: Math.round(r.kelly / maxKelly * 100), actRel: Math.round(r.actualAvgLot / maxLot * 100) }));
}

/* ── Blowup risk (bootstrap simulation) ── */
function computeBlowupRisk(trades, startingCapital = 1000, horizon = 30, sims = 300, ruinFraction = 0.45) {
  const pnls = trades.map(t => t.pnl);
  let seed = 99; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  let ruinCount = 0;
  const samplePaths = [];
  for (let s = 0; s < sims; s++) {
    let equity = startingCapital, ruined = false;
    const path = [equity];
    for (let i = 0; i < horizon; i++) {
      const idx = Math.floor(rnd() * pnls.length);
      equity += pnls[idx];
      path.push(equity);
      if (equity <= startingCapital * (1 - ruinFraction)) ruined = true;
    }
    if (ruined) ruinCount++;
    if (s < 7) samplePaths.push(path);
  }
  return { ruinProb: Math.round(ruinCount / sims * 100), samplePaths, horizon, startingCapital, ruinFraction };
}

/* ── Luck vs skill decomposition (simplified heuristic) ── */
function computeLuckSkill(trades) {
  const medCond = median(trades.map(t => t.conditions.length));
  const high = trades.filter(t => t.conditions.length >= medCond);
  const low = trades.filter(t => t.conditions.length < medCond);
  const wrHigh = high.length ? Math.round(high.filter(t => t.pnl > 0).length / high.length * 100) : 0;
  const wrLow = low.length ? Math.round(low.filter(t => t.pnl > 0).length / low.length * 100) : 0;
  const gap = wrHigh - wrLow;
  const skillPct = Math.max(15, Math.min(85, 50 + gap));
  return { skillPct, luckPct: 100 - skillPct, wrHigh, wrLow, gap };
}

/* ── Style drift detector ── */
function computeStyleDrift(trades) {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  const recent = sorted.slice(-15), baseline = sorted.slice(0, -15);
  const stat = arr => ({
    wr: arr.length ? Math.round(arr.filter(t => t.pnl > 0).length / arr.length * 100) : 0,
    avgLot: arr.length ? +(arr.reduce((a, t) => a + parseFloat(t.lotSize), 0) / arr.length).toFixed(2) : 0,
    mistakeRate: arr.length ? Math.round(arr.filter(t => t.mistakes.length > 0).length / arr.length * 100) : 0,
  });
  const r = stat(recent), b = stat(baseline);
  const flags = [];
  if (Math.abs(r.wr - b.wr) >= 15) flags.push({ label: "نسبة الفوز", from: b.wr + "%", to: r.wr + "%", dir: r.wr > b.wr ? "up" : "down" });
  if (Math.abs(r.avgLot - b.avgLot) >= b.avgLot * 0.3) flags.push({ label: "متوسط حجم الصفقة", from: b.avgLot, to: r.avgLot, dir: r.avgLot > b.avgLot ? "up" : "down" });
  if (Math.abs(r.mistakeRate - b.mistakeRate) >= 12) flags.push({ label: "نسبة الأخطاء", from: b.mistakeRate + "%", to: r.mistakeRate + "%", dir: r.mistakeRate > b.mistakeRate ? "up" : "down" });
  return { flags, recent: r, baseline: b };
}

/* ── written analysis generator ── */
function generateWrittenAnalysis(a) {
  const strengths = [], weaknesses = [], recs = [];
  if (a.wr >= 55) strengths.push(`نسبة فوز جيدة (${a.wr}%) تدل على انتقاء صفقات مدروس`);
  if (a.profitFactor >= 1.5) strengths.push(`Profit Factor قوي (${a.profitFactor.toFixed(2)}) — الأرباح تفوق الخسائر بوضوح`);
  if (a.mistakeRate < 15) strengths.push("نسبة الأخطاء السلوكية منخفضة نسبياً");
  if (a.maxDrawdownPct < 15) strengths.push("التراجعات محدودة ومُدارة بشكل جيد");
  if (!strengths.length) strengths.push("الأداء ضمن نطاق مقبول لكن بدون نقطة تميّز واضحة بعد");

  if (a.wr < 45) weaknesses.push(`نسبة الفوز منخفضة نسبياً (${a.wr}%)`);
  if (a.noSL > 0) weaknesses.push(`${a.noSL} صفقة نُفّذت بدون وقف خسارة محدد`);
  if (a.mistakeRate >= 20) weaknesses.push(`نسبة أخطاء مرتفعة (${a.mistakeRate}%) تحتاج معالجة`);
  if (a.maxDrawdownPct >= 20) weaknesses.push(`تراجع كبير من القمة (${a.maxDrawdownPct}%)`);
  if (!weaknesses.length) weaknesses.push("لا توجد نقاط ضعف حرجة حالياً");

  recs.push(a.noSL > 0 ? "تثبيت وقف الخسارة كقاعدة إلزامية بلا استثناء بالصفقة القادمة" : "الاستمرار بالالتزام الحالي بوقف الخسارة");
  recs.push(a.setupStats[0] ? `التركيز أكثر على إعداد "${a.setupStats[0].key}" — الأعلى ربحية حالياً` : "تحديد الإعداد الأكثر ربحية بمتابعة أطول");
  if (a.mistakeRate >= 15) recs.push("مراجعة الحالة الذهنية قبل التنفيذ لتقليل الأخطاء السلوكية");

  const verdict = a.wr >= 55 && a.profitFactor >= 1.4
    ? "أداء عام إيجابي ومتّسق نسبياً — الأولوية الآن الحفاظ على الانضباط مع أي زيادة بالحجم."
    : a.profitFactor < 1
      ? "الحساب يخسر أكثر مما يربح حالياً — يستدعي مراجعة جذرية للخطة قبل الاستمرار بنفس الوتيرة."
      : "أداء متوسط بحاجة لضبط دقيق في نقاط محددة أكثر من حاجته لتغيير جذري.";

  return { verdict, strengths, weaknesses, recs };
}

/* ══════════════════════════════════════════════════════════
   COMPONENTS
   ══════════════════════════════════════════════════════════ */

function WrittenAnalysisCard({ a }) {
  const w = generateWrittenAnalysis(a);
  return (
    <Panel glow={GOLD}>
      <SectionHead icon={<Icon name="brain" size={18} color={GOLD} />} color={GOLD} title="تحليل الحالة" subtitle="ملخّص تنفيذي يجمع كل المؤشرات بخلاصة واحدة مفهومة"
        info="يُبنى تلقائياً من كل المقاييس المحسوبة — نقطة انطلاق سريعة قبل الغوص بالتفاصيل." />
      <p style={{ fontSize: 13.5, color: "#1D1D1F", lineHeight: 1.8, fontWeight: 600, marginBottom: 18 }}>{w.verdict}</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <div>
          <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: GREEN, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 9 }}>
            <Icon name="checkCircle" size={12} color={GREEN} /> نقاط القوة
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {w.strengths.map((s, i) => <p key={i} style={{ fontSize: 12, color: "rgba(0,0,0,0.68)", lineHeight: 1.55 }}>• {s}</p>)}
          </div>
        </div>
        <div>
          <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: RED, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 9 }}>
            <Icon name="alertCircle" size={12} color={RED} /> نقاط الضعف
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {w.weaknesses.map((s, i) => <p key={i} style={{ fontSize: 12, color: "rgba(0,0,0,0.68)", lineHeight: 1.55 }}>• {s}</p>)}
          </div>
        </div>
      </div>
      <div style={{ paddingTop: 16, borderTop: "1px solid rgba(0,122,255,0.15)" }}>
        <p style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: GOLD_LIGHT, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 9 }}>
          <Icon name="bulb" size={12} color={GOLD_LIGHT} /> توصيات عملية
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          {w.recs.map((r, i) => (
            <p key={i} style={{ fontSize: 12, color: "rgba(0,0,0,0.75)", lineHeight: 1.55, background: "rgba(0,122,255,0.06)", border: "1px solid rgba(0,122,255,0.14)", borderRadius: 9, padding: "9px 13px" }}>→ {r}</p>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function MonthlyPerformance({ monthly }) {
  const maxAbs = Math.max(...monthly.map(m => Math.abs(m.pnl)), 1);
  return (
    <Panel>
      <SectionHead icon={<Icon name="calendar" size={16} color={GOLD_LIGHT} />} color={GOLD_LIGHT} title="الأداء الشهري" subtitle="تتبّع النتيجة الصافية شهراً بشهر" />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {monthly.map(m => {
          const pos = m.pnl >= 0, w = Math.min(100, Math.abs(m.pnl) / maxAbs * 100);
          return (
            <div key={m.month} style={{ display: "grid", gridTemplateColumns: "70px 1fr 100px", gap: 12, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "rgba(0,0,0,0.5)", fontFamily: mono, fontWeight: 700 }}>{m.month}</span>
              <div style={{ height: 8, background: "rgba(0,0,0,0.05)", borderRadius: 4 }}>
                <div style={{ height: 8, width: w + "%", borderRadius: 4, background: pos ? "linear-gradient(90deg,#059669,#10b981)" : "linear-gradient(90deg,#dc2626,#ef4444)", boxShadow: `0 0 10px ${pos ? "#10b98170" : "#ef444470"}` }} />
              </div>
              <span style={{ fontSize: 12, fontWeight: 800, color: pos ? GREEN : RED, fontFamily: mono, textAlign: "left" }}>{pos ? "+" : ""}${m.pnl.toFixed(0)} <span style={{ color: "rgba(0,0,0,0.3)", fontWeight: 500 }}>· {m.n}</span></span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function BlindSpotDetector({ rows }) {
  if (!rows.length) return (
    <Panel glow={PURPLE}>
      <SectionHead icon={<Icon name="zap" size={17} color={PURPLE} />} color={PURPLE} shape="hex" title="محرك أعمى النقاط" subtitle="تركيبات نادرة الحدوث لكن بنتيجة متطرفة"
        info="يقارن كل متغيّر بكل متغيّر تاني (رمز×جلسة، إعداد×يوم) ويطلع بس التركيبات القليلة العدد لكن متطرفة النتيجة — تكتشف ما لا تلاحظه بالنظرة العادية." />
      <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 16 }}>لا توجد تركيبات متطرفة كافية بالبيانات الحالية</p>
    </Panel>
  );
  return (
    <Panel glow={PURPLE}>
      <SectionHead icon={<Icon name="zap" size={17} color={PURPLE} />} color={PURPLE} shape="hex" title="محرك أعمى النقاط" subtitle="تركيبات نادرة الحدوث لكن بنتيجة متطرفة"
        info="يقارن كل متغيّر بكل متغيّر تاني (رمز×جلسة، إعداد×يوم) ويطلع بس التركيبات القليلة العدد لكن متطرفة النتيجة — تكتشف ما لا تلاحظه بالنظرة العادية." />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map(r => {
          const pos = r.avg >= 0, col = pos ? GREEN : RED;
          return (
            <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", borderRadius: 12, background: `${col}0a`, border: `1px solid ${col}25` }}>
              <IconFrame icon={<Icon name={pos ? "trendUp" : "alertCircle"} size={13} color={col} />} color={col} size={32} />
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 12.5, fontWeight: 700, color: "rgba(0,0,0,0.85)" }}>{r.key}</p>
                <p style={{ fontSize: 10, color: "rgba(0,0,0,0.35)", marginTop: 2 }}>عيّنة صغيرة: {r.n} صفقات فقط — راقب قبل التعميم</p>
              </div>
              <span style={{ fontSize: 14, fontWeight: 900, color: col, fontFamily: mono }}>{pos ? "+" : ""}${r.avg.toFixed(0)}<span style={{ fontSize: 9, color: "rgba(0,0,0,0.3)" }}>/صفقة</span></span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function CounterfactualEngine({ a, trades }) {
  const [scenario, setScenario] = useState(null);
  const baseline = a.equityCurve;
  const worstSetup = [...a.setupStats].sort((x, y) => x.pnl - y.pnl)[0]?.key;
  const scenarios = {
    discipline: { label: "لو تم تجاهل كل صفقة غير ملتزمة كاملاً بالخطة", color: CYAN, filter: t => t.conditions.length >= 15 },
    dropWorst: { label: `لو تم استبعاد الإعداد الأضعف ("${worstSetup}") تماماً`, color: RED, filter: t => t.setup !== worstSetup },
    protectedOnly: { label: "لو تم تنفيذ فقط الصفقات المحمية بوقف خسارة", color: GREEN, filter: t => !!t.sl },
  };
  const buildCurve = filterFn => {
    let cum = 0;
    return a.sorted.filter(filterFn).map(t => { cum += t.pnl; return { cum }; });
  };
  const altCurve = scenario ? buildCurve(scenarios[scenario].filter) : null;
  const w = 100, h = 68;
  const allVals = [...baseline.map(d => d.cum), ...(altCurve || []).map(d => d.cum)];
  const mn = Math.min(0, ...allVals), mx = Math.max(0, ...allVals), rng = mx - mn || 1;
  const path = (data) => data.map((d, i) => `${(i / (data.length - 1 || 1)) * w},${h - ((d.cum - mn) / rng) * h}`).join(" ");
  const delta = altCurve && altCurve.length ? altCurve[altCurve.length - 1].cum - baseline[baseline.length - 1].cum : 0;
  return (
    <Panel glow={CYAN}>
      <SectionHead icon={<Icon name="shuffle" size={16} color={CYAN} />} color={CYAN} title="محاكي القرار البديل" subtitle="إعادة بناء المسار كاملاً بافتراض قرار مختلف"
        info="بدل توقّع مستقبل، يعيد بناء الماضي فعلياً بافتراض قرار مختلف بكل صفقة — تحليل سببي (Counterfactual) مو مجرد وصف." />
      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {Object.entries(scenarios).map(([k, sc]) => (
          <button key={k} onClick={() => setScenario(scenario === k ? null : k)} style={{
            padding: "8px 14px", borderRadius: 10, cursor: "pointer", fontSize: 11.5, fontWeight: 700, fontFamily: font,
            border: `1px solid ${scenario === k ? sc.color + "70" : "rgba(0,0,0,0.1)"}`,
            background: scenario === k ? `${sc.color}20` : "rgba(0,0,0,0.03)",
            color: scenario === k ? sc.color : "rgba(0,0,0,0.5)", boxShadow: scenario === k ? `0 0 12px ${sc.color}40` : "none",
          }}>{sc.label}</button>
        ))}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ overflow: "visible" }}>
        <polyline points={path(baseline)} fill="none" stroke={GOLD} strokeWidth="1.8" vectorEffect="non-scaling-stroke" style={{ filter: `drop-shadow(0 0 4px ${GOLD}80)` }} />
        {altCurve && <polyline points={path(altCurve)} fill="none" stroke={scenarios[scenario].color} strokeWidth="1.8" strokeDasharray="4,3" vectorEffect="non-scaling-stroke" style={{ filter: `drop-shadow(0 0 4px ${scenarios[scenario].color}90)` }} />}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10 }}>
        <span style={{ fontSize: 10.5, color: GOLD_LIGHT }}>— الواقع الفعلي</span>
        {scenario && <span style={{ fontSize: 12, fontWeight: 800, color: delta >= 0 ? GREEN : RED, fontFamily: mono }}>الفرق: {delta >= 0 ? "+" : ""}${delta.toFixed(0)}</span>}
      </div>
    </Panel>
  );
}

function BlowupRiskModel({ risk }) {
  const col = risk.ruinProb >= 30 ? RED : risk.ruinProb >= 12 ? AMBER : GREEN;
  const w = 100, h = 60;
  const allVals = risk.samplePaths.flat();
  const mn = Math.min(...allVals, 0), mx = Math.max(...allVals);
  const rng = mx - mn || 1;
  return (
    <Panel glow={col}>
      <SectionHead icon={<Icon name="activity" size={16} color={col} />} color={col} title="نموذج التنبؤ بالانهيار" subtitle={`احتمال فقدان ${Math.round(risk.ruinFraction * 100)}% من رأس المال خلال ${risk.horizon} صفقة قادمة`}
        info="محاكاة Bootstrap: يعيد سحب نتائج صفقات حقيقية من سجل المتداول عشوائياً 300 مرة لبناء مسارات مستقبلية محتملة، ويحسب نسبة المسارات التي تصل لحد الانهيار. أسلوب إحصائي مبسّط وليس ضماناً." />
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: 32, fontWeight: 900, color: col, fontFamily: mono }}>{risk.ruinProb}%</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>احتمال الانهيار</p>
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ overflow: "visible" }}>
            <line x1="0" x2={w} y1={h - ((0 - mn) / rng) * h} y2={h - ((0 - mn) / rng) * h} stroke="rgba(0,0,0,0.15)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
            {risk.samplePaths.map((path, pi) => (
              <polyline key={pi} points={path.map((v, i) => `${(i / (path.length - 1)) * w},${h - ((v - mn) / rng) * h}`).join(" ")}
                fill="none" stroke={col} strokeWidth="1" opacity="0.5" vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
        </div>
      </div>
      <p style={{ fontSize: 11, color: "rgba(0,0,0,0.45)", lineHeight: 1.6 }}>كل خط رفيع يمثّل مساراً مستقبلياً محتملاً بناءً على توزيع نتائجك التاريخية الفعلية — مو تخمين عشوائي.</p>
    </Panel>
  );
}

function LuckVsSkill({ ls }) {
  return (
    <Panel glow={AMBER}>
      <SectionHead icon={<Icon name="dice" size={16} color={AMBER} />} color={AMBER} title="الحظ مقابل المهارة" subtitle="أي جزء من أدائك عائد لانضباطك، وأيه عائد لتقلّب السوق البحت؟"
        info="مقياس مبسّط: يقارن نسبة الفوز بالصفقات عالية الانضباط (شروط دخول محقَّقة بالكامل) مقابل منخفضة الانضباط. الفجوة بينهم تُنسب لـ'المهارة'، والباقي المشترك يُنسب لتقلّب السوق العام. تقدير توضيحي مبسّط، وليس نموذجاً إحصائياً معقّداً." />
      <div style={{ display: "flex", height: 22, borderRadius: 11, overflow: "hidden", marginBottom: 14 }}>
        <div style={{ width: ls.skillPct + "%", background: `linear-gradient(90deg,${GREEN}90,${GREEN})`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, color: "#04140d" }}>{ls.skillPct}%</span>
        </div>
        <div style={{ width: ls.luckPct + "%", background: `linear-gradient(90deg,${AMBER},${AMBER}90)`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ fontSize: 10.5, fontWeight: 800, color: "#2b1a02" }}>{ls.luckPct}%</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 20, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: GREEN }} /><span style={{ fontSize: 11, color: "rgba(0,0,0,0.55)" }}>مهارة (انضباط)</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: AMBER }} /><span style={{ fontSize: 11, color: "rgba(0,0,0,0.55)" }}>حظ / تقلّب السوق</span></div>
      </div>
      <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.6)", lineHeight: 1.65 }}>
        نسبة الفوز بالصفقات عالية الانضباط <b style={{ color: GREEN }}>{ls.wrHigh}%</b> مقابل <b style={{ color: AMBER }}>{ls.wrLow}%</b> بالصفقات منخفضة الانضباط —
        {ls.gap > 5 ? " فجوة واضحة تدعم إنو الانضباط فعلاً بيصنع فرق حقيقي." : " فجوة محدودة، يعني جزء أكبر من النتيجة الحالية متأثر بتقلّب السوق العام."}
      </p>
    </Panel>
  );
}

function StyleDrift({ sd }) {
  if (!sd.flags.length) return (
    <Panel glow={GOLD}>
      <SectionHead icon={<Icon name="compass" size={16} color={GOLD} />} color={GOLD} title="كاشف الانحراف عن الهوية" subtitle="مقارنة السلوك الحالي بالنمط التاريخي المُثبت"
        info="يقارن آخر 15 صفقة بباقي السجل التاريخي عبر نسبة الفوز، متوسط الحجم، ونسبة الأخطاء — أي انحراف كبير هو إشارة مبكرة قبل ظهوره بالأرقام العامة." />
      <p style={{ fontSize: 12, color: "rgba(0,0,0,0.35)", textAlign: "center", padding: 10 }}>لا يوجد انحراف واضح — السلوك الحالي متّسق مع النمط التاريخي.</p>
    </Panel>
  );
  return (
    <Panel glow={RED}>
      <SectionHead icon={<Icon name="compass" size={16} color={RED} />} color={RED} alert title="كاشف الانحراف عن الهوية" subtitle="مقارنة السلوك الحالي بالنمط التاريخي المُثبت"
        info="يقارن آخر 15 صفقة بباقي السجل التاريخي عبر نسبة الفوز، متوسط الحجم، ونسبة الأخطاء — أي انحراف كبير هو إشارة مبكرة قبل ظهوره بالأرقام العامة." />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {sd.flags.map(f => (
          <div key={f.label} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 10, background: "rgba(239,68,68,0.07)", border: "1px solid rgba(239,68,68,0.22)" }}>
            <Icon name={f.dir === "up" ? "trendUp" : "activity"} size={14} color={RED} />
            <span style={{ fontSize: 12.5, color: "rgba(0,0,0,0.75)", fontWeight: 600, flex: 1 }}>{f.label}</span>
            <span style={{ fontSize: 12, fontFamily: mono, color: "rgba(0,0,0,0.4)" }}>{f.from} ← <b style={{ color: RED }}>{f.to}</b></span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function KellySizing({ rows }) {
  return (
    <Panel glow={GREEN}>
      <SectionHead icon={<Icon name="sliders" size={16} color={GREEN} />} color={GREEN} title="محرك الحجم الأمثل (Kelly)" subtitle="مقارنة الحجم الموصى به رياضياً بالحجم الفعلي المستخدم"
        info="نسخة مبسّطة من معادلة Kelly: f = p − (1−p)/b حيث p نسبة الفوز وb نسبة متوسط الربح لمتوسط الخسارة. القيم مُطبّعة نسبياً للمقارنة، وليست توصية مالية مباشرة." />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {rows.map(r => (
          <div key={r.setup}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: "rgba(0,0,0,0.7)", fontWeight: 600 }}>{r.setup}</span>
              <span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.35)" }}>WR {r.winRate}% · {r.n} صفقة</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 9.5, color: GREEN, width: 60 }}>الموصى به</span>
                <div style={{ flex: 1, height: 7, background: "rgba(0,0,0,0.04)", borderRadius: 4 }}>
                  <div style={{ height: 7, width: r.recRel + "%", borderRadius: 4, background: GREEN, boxShadow: `0 0 8px ${GREEN}60` }} />
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 9.5, color: GOLD_LIGHT, width: 60 }}>الفعلي</span>
                <div style={{ flex: 1, height: 7, background: "rgba(0,0,0,0.04)", borderRadius: 4 }}>
                  <div style={{ height: 7, width: r.actRel + "%", borderRadius: 4, background: GOLD_LIGHT, boxShadow: `0 0 8px ${GOLD_LIGHT}50` }} />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

/* ══════════════════════════════════════════════════════════
   MAIN APP
   ══════════════════════════════════════════════════════════ */

function AnalysisTab({ trades }) {
  const a = useMemo(() => computeAnalysis(trades), [trades]);
  const blindSpots = useMemo(() => computeBlindSpots(trades), [trades]);
  const kelly = useMemo(() => computeKelly(a.setupStats, trades), [a, trades]);
  const blowup = useMemo(() => computeBlowupRisk(trades), [trades]);
  const luckSkill = useMemo(() => computeLuckSkill(trades), [trades]);
  const styleDrift = useMemo(() => computeStyleDrift(trades), [trades]);

  return (
      <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        <WrittenAnalysisCard a={a} />
        <MonthlyPerformance monthly={a.monthly} />

        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em" }}>تحليل إحصائي متقدّم</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <BlindSpotDetector rows={blindSpots} />
        <CounterfactualEngine a={a} trades={trades} />
        {a.count >= MIN_TRADES_ADVANCED ? <BlowupRiskModel risk={blowup} /> : (
          <Panel glow={GOLD}>
            <SectionHead icon={<Icon name="activity" size={16} color={GOLD} />} color={GOLD} title="نموذج التنبؤ بالانهيار" subtitle="يحتاج سجل صفقات أكبر ليعطي محاكاة موثوقة" />
            <InsufficientData current={a.count} />
          </Panel>
        )}
        <LuckVsSkill ls={luckSkill} />
        <StyleDrift sd={styleDrift} />
        {a.count >= MIN_TRADES_ADVANCED ? <KellySizing rows={kelly} /> : (
          <Panel glow={GREEN}>
            <SectionHead icon={<Icon name="sliders" size={16} color={GREEN} />} color={GREEN} title="محرك الحجم الأمثل (Kelly)" subtitle="يحتاج عدد كافٍ من الصفقات لكل إعداد ليكون دقيقاً" />
            <InsufficientData current={a.count} />
          </Panel>
        )}

      </div>
  );
}

/* ══════════════════════════════════════════════════════════
   PSYCHOLOGY TAB — behavioral & emotional deep-dive
   ══════════════════════════════════════════════════════════ */
/* ══════════════════════════════════════════════════════════
   MOCK DATA
   ══════════════════════════════════════════════════════════ */

const MOTIVATIONS = [
  "الخسارة اليوم مو فشل، هي بيانات لخطتي الجاية.",
  "الانضباط بلحظة الإغراء هو الفرق الحقيقي بين المحترف والهاوي.",
  "ما بلاحق السوق، بستنى السوق يجي لخطتي.",
  "كل صفقة ملتزمة بالخطة هي فوز، بغض النظر عن نتيجتها.",
];

/* ══════════════════════════════════════════════════════════
   THEME
   ══════════════════════════════════════════════════════════ */






/* ══════════════════════════════════════════════════════════
   PSYCHOLOGY STATS ENGINE
   ══════════════════════════════════════════════════════════ */
function computePsychMetrics(trades) {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  let revengeTrades = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i - 1].pnl < 0 && sorted[i].pnl < sorted[i - 1].pnl) revengeTrades++;
  const byDay = {}; sorted.forEach(t => { byDay[t.date] = (byDay[t.date] || 0) + 1; });
  const overtradeDays = Object.values(byDay).filter(n => n > 3).length;
  const fomoTrades = trades.filter(t => t.conditions.length < 8).length;
  const noSL = trades.filter(t => !t.sl).length;
  const discScore = Math.max(0, 100 - Math.round(noSL / trades.length * 60) - Math.round(revengeTrades / trades.length * 100 * 0.5) - Math.round(fomoTrades / trades.length * 30));
  let recoveries = 0, breaks = 0;
  for (let i = 1; i < sorted.length; i++) if (sorted[i - 1].pnl < 0) { if (sorted[i].pnl > 0) recoveries++; else breaks++; }
  const emotionScore = recoveries + breaks > 0 ? Math.round(recoveries / (recoveries + breaks) * 100) : 50;
  const setupQuality = Math.round((trades.length - fomoTrades) / trades.length * 100);
  const riskMgmt = Math.round((trades.length - noSL) / trades.length * 100);
  return { sorted, revengeTrades, overtradeDays, fomoTrades, noSL, discScore, emotionScore, setupQuality, riskMgmt, byDay, count: trades.length };
}

function computePrePostBehavior(sorted) {
  const afterWin = [], afterLoss = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], cur = sorted[i];
    if (prev.pnl > 0) afterWin.push(cur); else afterLoss.push(cur);
  }
  const stat = arr => ({
    avgLot: arr.length ? +(arr.reduce((a, t) => a + parseFloat(t.lotSize), 0) / arr.length).toFixed(2) : 0,
    avgRR: arr.length ? +(arr.reduce((a, t) => a + t.rr, 0) / arr.length).toFixed(2) : 0,
    discipline: arr.length ? Math.round(arr.reduce((a, t) => a + t.conditions.length, 0) / arr.length / 20 * 100) : 0,
    slRate: arr.length ? Math.round(arr.filter(t => t.sl).length / arr.length * 100) : 0,
  });
  return { afterWin: stat(afterWin), afterLoss: stat(afterLoss) };
}

function computeEmotionalCycle(sorted) {
  const stages = { "1": [], "2": [], "3": [], "4+": [] };
  let streak = 0;
  sorted.forEach(t => {
    if (t.pnl < 0) { streak++; stages[streak >= 4 ? "4+" : String(streak)].push(t); }
    else streak = 0;
  });
  return Object.entries(stages).map(([k, arr]) => ({
    stage: k, n: arr.length,
    avgLot: arr.length ? +(arr.reduce((a, t) => a + parseFloat(t.lotSize), 0) / arr.length).toFixed(2) : 0,
    avgDisc: arr.length ? Math.round(arr.reduce((a, t) => a + t.conditions.length, 0) / arr.length / 20 * 100) : 0,
  }));
}

function computeMentalFatigue(sorted) {
  const dates = [...new Set(sorted.map(t => t.date))].sort();
  const dayStreakOf = {};
  let streak = 1; dayStreakOf[dates[0]] = 1;
  for (let i = 1; i < dates.length; i++) {
    const diffDays = Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 86400000);
    streak = diffDays <= 1 ? streak + 1 : 1;
    dayStreakOf[dates[i]] = streak;
  }
  const early = sorted.filter(t => dayStreakOf[t.date] <= 2);
  const late = sorted.filter(t => dayStreakOf[t.date] >= 5);
  const wr = arr => arr.length ? Math.round(arr.filter(t => t.pnl > 0).length / arr.length * 100) : 0;
  return { wrEarly: wr(early), wrLate: wr(late), currentStreak: dayStreakOf[dates[dates.length - 1]], nEarly: early.length, nLate: late.length };
}

function computeAchievements(sorted, avgLot) {
  const items = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], cur = sorted[i];
    if (prev.pnl < 0 && cur.sl && parseFloat(cur.lotSize) <= avgLot * 1.05 && cur.conditions.length >= 16) {
      items.push({ date: cur.date, symbol: cur.symbol });
    }
  }
  return items.slice(-5).reverse();
}

function computeResetCompliance(sorted) {
  let flagged = 0, paused = 0;
  for (let i = 1; i < sorted.length - 1; i++) {
    if (sorted[i - 1].pnl < 0 && sorted[i].pnl < sorted[i - 1].pnl) {
      flagged++;
      if (sorted[i + 1] && sorted[i + 1].date !== sorted[i].date) paused++;
    }
  }
  return { flagged, paused, rate: flagged ? Math.round(paused / flagged * 100) : 100 };
}

/* ══════════════════════════════════════════════════════════
   COMPONENTS
   ══════════════════════════════════════════════════════════ */

function WhoopRings({ m }) {
  const rings = [
    { label: "الانضباط", pct: m.discScore, col: GOLD, icon: "shield", tip: m.discScore >= 80 ? "انضباط ممتاز — التزام مستمر بالخطة" : m.discScore >= 60 ? "انضباط جيد لكن فيه صفقات خارج الخطة" : "الانضباط منخفض — راجع شروط الدخول" },
    { label: "التحكم العاطفي", pct: m.emotionScore, col: GREEN, icon: "heart", tip: m.emotionScore >= 70 ? "تعافٍ ممتاز بعد الخسائر" : m.emotionScore >= 50 ? "تحكم عاطفي متوسط" : "صعوبة بالتعافي بعد الخسائر" },
    { label: "جودة الإعداد", pct: m.setupQuality, col: PURPLE, icon: "clipboard", tip: "نسبة الصفقات بإعداد وشروط واضحة" },
    { label: "إدارة المخاطر", pct: m.riskMgmt, col: CYAN, icon: "shield", tip: "نسبة الصفقات المحمية بوقف خسارة" },
  ];
  return (
    <Panel glow={GOLD}>
      <p style={{ fontSize: 10, color: "rgba(0,122,255,0.75)", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".12em", marginBottom: 20 }}>مؤشرات الأداء النفسي</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16 }}>
        {rings.map(ring => {
          const circ = 2 * Math.PI * 38, offset = circ * (1 - ring.pct / 100);
          return (
            <div key={ring.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <div style={{ position: "relative", width: 100, height: 100 }}>
                <svg width={100} height={100} viewBox="0 0 100 100">
                  <circle cx={50} cy={50} r={38} fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth={10} />
                  <circle cx={50} cy={50} r={38} fill="none" stroke={ring.col} strokeWidth={10} strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
                    style={{ transform: "rotate(-90deg)", transformOrigin: "50% 50%", filter: `drop-shadow(0 0 8px ${ring.col}80)`, transition: "stroke-dashoffset 1.2s cubic-bezier(.34,1.56,.64,1)" }} />
                  <text x={50} y={47} textAnchor="middle" fill={ring.col} fontSize={16} fontWeight={900} fontFamily={mono}>{ring.pct}</text>
                  <text x={50} y={60} textAnchor="middle" fill="rgba(0,0,0,0.4)" fontSize={9} fontWeight={600}>%</text>
                </svg>
                <div style={{ position: "absolute", top: -4, right: -4, width: 24, height: 24, borderRadius: "50%", background: "rgba(10,7,0,0.92)", border: `1px solid ${ring.col}50`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon name={ring.icon} size={11} color={ring.col} />
                </div>
              </div>
              <div style={{ textAlign: "center" }}>
                <p style={{ fontSize: 11, fontWeight: 700, color: "rgba(0,0,0,0.7)" }}>{ring.label}</p>
                <p style={{ fontSize: 9, color: "rgba(0,0,0,0.3)", marginTop: 2, lineHeight: 1.4, maxWidth: 100 }}>{ring.tip}</p>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function BehavioralAlerts({ m }) {
  const items = [
    { icon: "dice", label: "صفقات انتقام", value: m.revengeTrades, total: m.count, warn: m.revengeTrades > 5, col: RED, tip: "خسارة تليها خسارة أكبر = مؤشر تداول انتقامي" },
    { icon: "alertTriangle", label: "أيام مبالغة", value: m.overtradeDays, total: Object.keys(m.byDay).length, warn: m.overtradeDays > 3, col: AMBER, tip: "أيام بأكثر من 3 صفقات — خطر تداول مفرط" },
    { icon: "wind", label: "صفقات FOMO", value: m.fomoTrades, total: m.count, warn: m.fomoTrades > m.count * 0.3, col: PURPLE, tip: "صفقات بشروط دخول ضعيفة أو غير مكتملة" },
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
      {items.map(item => {
        const pct = item.total > 0 ? Math.round(item.value / item.total * 100) : 0;
        return (
          <Panel key={item.label} glow={item.warn ? item.col : undefined}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <IconFrame icon={<Icon name={item.icon} size={13} color={item.col} />} color={item.col} size={32} alert={item.warn} />
              {item.warn && <span style={{ fontSize: 9, fontWeight: 700, color: item.col, background: `${item.col}15`, border: `1px solid ${item.col}30`, borderRadius: 5, padding: "2px 7px" }}>تنبيه</span>}
            </div>
            <p style={{ fontSize: 22, fontWeight: 900, color: item.warn ? item.col : "#1D1D1F", fontFamily: mono }}>{item.value}</p>
            <p style={{ fontSize: 11, fontWeight: 700, color: "rgba(0,0,0,0.5)", marginTop: 3 }}>{item.label}</p>
            <div style={{ marginTop: 9, height: 3, background: "rgba(0,0,0,0.06)", borderRadius: 3 }}>
              <div style={{ height: 3, width: pct + "%", background: `linear-gradient(90deg,${item.col},${item.col}80)`, borderRadius: 3 }} />
            </div>
            <p style={{ fontSize: 9, color: "rgba(0,0,0,0.3)", marginTop: 6, lineHeight: 1.5 }}>{item.tip}</p>
          </Panel>
        );
      })}
    </div>
  );
}

function PostWinLossFingerprint({ pp }) {
  const rows = [
    { label: "متوسط الحجم", win: pp.afterWin.avgLot, loss: pp.afterLoss.avgLot, unit: "" },
    { label: "متوسط RR المستهدف", win: pp.afterWin.avgRR, loss: pp.afterLoss.avgRR, unit: "" },
    { label: "الانضباط بالشروط", win: pp.afterWin.discipline, loss: pp.afterLoss.discipline, unit: "%" },
    { label: "نسبة وضع وقف خسارة", win: pp.afterWin.slRate, loss: pp.afterLoss.slRate, unit: "%" },
  ];
  return (
    <Panel glow={CYAN}>
      <SectionHead icon={<Icon name="repeat" size={16} color={CYAN} />} color={CYAN} title="بصمة السلوك بعد الفوز والخسارة" subtitle="هل تتصرف بنفس الاتساق بعد فوز وبعد خسارة؟"
        info="يقارن أول صفقة تأتي بعد فوز بأول صفقة تأتي بعد خسارة عبر 4 مقاييس سلوكية — فجوة كبيرة بينهم تكشف تحيّزاً عاطفياً حقيقياً." />
      <div style={{ display: "flex", gap: 20, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: GREEN }} /><span style={{ fontSize: 11, color: "rgba(0,0,0,0.55)" }}>بعد فوز</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: RED }} /><span style={{ fontSize: 11, color: "rgba(0,0,0,0.55)" }}>بعد خسارة</span></div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {rows.map(r => {
          const max = Math.max(r.win, r.loss, 1);
          return (
            <div key={r.label}>
              <p style={{ fontSize: 11.5, color: "rgba(0,0,0,0.6)", fontWeight: 600, marginBottom: 6 }}>{r.label}</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {[["win", GREEN, r.win], ["loss", RED, r.loss]].map(([k, col, v]) => (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ flex: 1, height: 8, background: "rgba(0,0,0,0.04)", borderRadius: 4 }}>
                      <div style={{ height: 8, width: Math.max(4, v / max * 100) + "%", borderRadius: 4, background: col, boxShadow: `0 0 8px ${col}55` }} />
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 800, color: col, fontFamily: mono, minWidth: 42, textAlign: "left" }}>{v}{r.unit}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function EmotionalCycle({ cycle }) {
  const maxLot = Math.max(...cycle.map(c => c.avgLot), 0.1);
  return (
    <Panel glow={AMBER}>
      <SectionHead icon={<Icon name="trendUp" size={16} color={AMBER} />} color={AMBER} title="دورة الانفعال بالسلاسل الخاسرة" subtitle="كيف يتغيّر سلوكك فعلياً كل ما طالت سلسلة الخسارة؟"
        info="تتبّع حقيقي (مو نظري) من سجل صفقاتك: يقارن متوسط الحجم والانضباط بأول خسارة بالسلسلة مقابل الخسارة الثالثة والرابعة فما فوق." />
      <div style={{ display: "flex", gap: 14 }}>
        {cycle.map(c => (
          <div key={c.stage} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 70 }}>
              <div style={{ width: 14, height: Math.max(4, c.avgLot / maxLot * 64), borderRadius: 4, background: `linear-gradient(180deg,${AMBER},${AMBER}80)`, boxShadow: `0 0 8px ${AMBER}50` }} title="متوسط الحجم" />
              <div style={{ width: 14, height: Math.max(4, c.avgDisc / 100 * 64), borderRadius: 4, background: `linear-gradient(180deg,${PURPLE},${PURPLE}80)`, boxShadow: `0 0 8px ${PURPLE}50` }} title="الانضباط" />
            </div>
            <p style={{ fontSize: 11, fontWeight: 800, color: "rgba(0,0,0,0.7)" }}>خسارة {c.stage}</p>
            <p style={{ fontSize: 9, color: "rgba(0,0,0,0.3)" }}>{c.n} حالة</p>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 20, marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(0,0,0,0.06)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: AMBER }} /><span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.5)" }}>متوسط حجم الصفقة</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: PURPLE }} /><span style={{ fontSize: 10.5, color: "rgba(0,0,0,0.5)" }}>مستوى الانضباط</span></div>
      </div>
    </Panel>
  );
}

function MentalFatigue({ mf }) {
  const col = mf.wrLate < mf.wrEarly - 10 ? RED : mf.wrLate < mf.wrEarly ? AMBER : GREEN;
  return (
    <Panel glow={col}>
      <SectionHead icon={<Icon name="battery" size={16} color={col} />} color={col} title="مؤشر الإرهاق الذهني التراكمي" subtitle="متى يجب تاخذ استراحة فعلياً؟"
        info="يقارن نسبة الفوز بأول يومي تداول متتاليين مقابل اليوم الخامس فما فوق بنفس السلسلة — تراجع واضح يعني الإرهاق بيأثر فعلاً." />
      <div style={{ display: "flex", alignItems: "center", gap: 20, marginBottom: 16, flexWrap: "wrap" }}>
        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: 26, fontWeight: 900, color: col, fontFamily: mono }}>{mf.currentStreak}</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>يوم تداول متتالي حالياً</p>
        </div>
        <div style={{ flex: 1, minWidth: 200, display: "flex", gap: 14 }}>
          <div style={{ flex: 1, textAlign: "center", background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "10px 8px" }}>
            <p style={{ fontSize: 16, fontWeight: 800, color: GREEN, fontFamily: mono }}>{mf.wrEarly}%</p>
            <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", marginTop: 3 }}>يوم 1-2 من السلسلة</p>
          </div>
          <div style={{ flex: 1, textAlign: "center", background: "rgba(0,0,0,0.03)", borderRadius: 10, padding: "10px 8px" }}>
            <p style={{ fontSize: 16, fontWeight: 800, color: col, fontFamily: mono }}>{mf.wrLate}%</p>
            <p style={{ fontSize: 9, color: "rgba(0,0,0,0.35)", marginTop: 3 }}>يوم 5+ من السلسلة</p>
          </div>
        </div>
      </div>
      <p style={{ fontSize: 11, color: "rgba(0,0,0,0.45)", lineHeight: 1.6 }}>
        {col === GREEN ? "لا يوجد تراجع واضح بالأداء مع طول أيام التداول المتتالية." : "الأداء يتراجع كل ما طالت أيام التداول بدون فاصل — استراحة يوم واحد كل 4-5 أيام تداول ممكن تحسّن النتيجة."}
      </p>
    </Panel>
  );
}

function AchievementJournal({ items }) {
  return (
    <Panel glow={GREEN}>
      <SectionHead icon={<Icon name="award" size={16} color={GREEN} />} color={GREEN} title="دفتر الإنجاز" subtitle="قرارات صحيحة اتخذتها رغم إغراء مخالفتها"
        info="يسجّل اللحظات اللي التزمت فيها بالحجم الطبيعي ووقف الخسارة رغم إنك جاي من خسارة — تعزيز إيجابي يوازن كل أدوات التحذير." />
      {items.length === 0 ? (
        <p style={{ fontSize: 12, color: "rgba(0,0,0,0.3)", textAlign: "center", padding: 14 }}>لا توجد حالات مسجّلة بعد ضمن هالفترة</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {items.map((it, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 12, background: "rgba(16,185,129,0.07)", border: "1px solid rgba(16,185,129,0.2)" }}>
              <Icon name="award" size={14} color={GREEN} />
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: 12, color: "rgba(0,0,0,0.8)", fontWeight: 600 }}>التزام منضبط رغم خسارة سابقة — {it.symbol}</p>
                <p style={{ fontSize: 10, color: "rgba(0,0,0,0.35)", marginTop: 2 }}>{it.date}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function ResetCompliance({ rc }) {
  const col = rc.rate >= 70 ? GREEN : rc.rate >= 40 ? AMBER : RED;
  return (
    <Panel glow={col}>
      <SectionHead icon={<Icon name="pause" size={16} color={col} />} color={col} title="مشغّل الاستراحة الإجبارية" subtitle="بعد اكتشاف نمط انتقامي، هل يتوقف فعلاً قبل الصفقة الجاية؟"
        info="يرصد كل مرة ظهر فيها نمط تداول انتقامي، ويتحقق هل الصفقة التالية جاءت بيوم مختلف (توقّف فعلي) أو بنفس اليوم (استمرار بلا توقف)." />
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div style={{ textAlign: "center" }}>
          <p style={{ fontSize: 30, fontWeight: 900, color: col, fontFamily: mono }}>{rc.rate}%</p>
          <p style={{ fontSize: 9.5, color: "rgba(0,0,0,0.4)", fontWeight: 700 }}>نسبة الالتزام بالتوقف</p>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ height: 10, borderRadius: 5, background: "rgba(0,0,0,0.05)" }}>
            <div style={{ height: 10, width: rc.rate + "%", borderRadius: 5, background: `linear-gradient(90deg,${col}80,${col})`, boxShadow: `0 0 10px ${col}60` }} />
          </div>
          <p style={{ fontSize: 10.5, color: "rgba(0,0,0,0.4)", marginTop: 8 }}>من أصل {rc.flagged} حالة انتقامية مرصودة، توقّف بـ{rc.paused} منها قبل الصفقة التالية.</p>
        </div>
      </div>
    </Panel>
  );
}

function MotivationsJournal({ items }) {
  return (
    <Panel glow={GOLD}>
      <SectionHead icon={<Icon name="quote" size={15} color={GOLD} />} color={GOLD} title="كلمات التحفيز الشخصية" />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.slice(0, 6).map((raw, i) => { const m = typeof raw === "string" ? raw : (raw && (raw.text || raw.q)) || JSON.stringify(raw); return (
          <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "12px 14px", background: "rgba(0,122,255,0.06)", border: "1px solid rgba(0,122,255,0.1)", borderRadius: 12 }}>
            <div style={{ width: 24, height: 24, borderRadius: "50%", background: "linear-gradient(135deg,rgba(0,122,255,0.3),rgba(0,122,255,0.1))", border: "1px solid rgba(0,122,255,0.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 900, color: GOLD_LIGHT, flexShrink: 0 }}>{i + 1}</div>
            <p style={{ fontSize: 13, color: "#1D1D1F", fontStyle: "italic", lineHeight: 1.7, flex: 1 }}>"{m}"</p>
          </div>
        ); })}
      </div>
    </Panel>
  );
}

/* ══════════════════════════════════════════════════════════
   MAIN APP
   ══════════════════════════════════════════════════════════ */

function PsychologyTab({ trades, motivations }) {
  const m = useMemo(() => computePsychMetrics(trades), [trades]);
  const pp = useMemo(() => computePrePostBehavior(m.sorted), [m]);
  const cycle = useMemo(() => computeEmotionalCycle(m.sorted), [m]);
  const mf = useMemo(() => computeMentalFatigue(m.sorted), [m]);
  const avgLot = useMemo(() => trades.reduce((a, t) => a + parseFloat(t.lotSize), 0) / trades.length, [trades]);
  const achievements = useMemo(() => computeAchievements(m.sorted, avgLot), [m, avgLot]);
  const resetCompliance = useMemo(() => computeResetCompliance(m.sorted), [m]);

  return (
      <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>

        <WhoopRings m={m} />
        <BehavioralAlerts m={m} />

        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 2px 2px" }}>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
          <span style={{ fontSize: 11, fontWeight: 800, color: GOLD_LIGHT, letterSpacing: ".12em" }}>غوص نفسي أعمق</span>
          <div style={{ flex: 1, height: 1, background: "linear-gradient(90deg,transparent,rgba(0,122,255,0.35),transparent)" }} />
        </div>

        <PostWinLossFingerprint pp={pp} />
        <EmotionalCycle cycle={cycle} />
        <MentalFatigue mf={mf} />
        <AchievementJournal items={achievements} />
        <ResetCompliance rc={resetCompliance} />
        {Array.isArray(motivations) && motivations.length > 0 && <MotivationsJournal items={motivations} />}

      </div>
  );
}

/* ══════════════════════════════════════════════════════════
   PLACEHOLDER TAB — for Analysis & Psychology (not redesigned yet)
   ══════════════════════════════════════════════════════════ */
function ComingSoonTab({ icon, title, desc }) {
  return (
    <div style={{ maxWidth: 1180, margin: "0 auto" }}>
      <div style={{
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16,
        padding: "80px 20px", borderRadius: 20, background: "linear-gradient(160deg,#181209,#100b04)",
        border: "1px dashed rgba(0,122,255,0.25)", textAlign: "center",
      }}>
        <div style={{
          width: 64, height: 64, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
          background: `radial-gradient(circle,${GOLD}30,${GOLD}06 70%)`, border: `1px solid ${GOLD}50`,
        }}>{icon}</div>
        <div>
          <p style={{ fontSize: 17, fontWeight: 800, color: "#1D1D1F" }}>{title}</p>
          <p style={{ fontSize: 12.5, color: "rgba(0,0,0,0.4)", marginTop: 8, maxWidth: 380, lineHeight: 1.6 }}>{desc}</p>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   HEADER + TAB NAVIGATION
   ══════════════════════════════════════════════════════════ */

const TABS = [
  { id: "overview", label: "Overview", icon: <Icon name="grid" size={15} /> },
  { id: "trades", label: "Trades", icon: <Icon name="list" size={15} /> },
  { id: "analysis", label: "Analysis", icon: <Icon name="trendUp" size={15} /> },
  { id: "psychology", label: "Psychology", icon: <Icon name="warning" size={15} /> },
];

function SidebarItem({ t, i, active, open, onSelect }) {
  return (
    <Pressable onClick={onSelect} scale={0.97} style={{
      display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12,
      background: active ? "rgba(0,122,255,0.12)" : "transparent",
      textAlign: "right", width: "100%",
      opacity: open ? 1 : 0,
      transition: `background .15s ${EASE_STANDARD}, opacity .3s ${EASE_STANDARD} ${open ? i * 0.035 : 0}s`,
    }}>
      <div style={{
        width: 30, height: 30, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        color: active ? GOLD : "rgba(60,60,67,0.5)",
      }}>{t.icon}</div>
      <span style={{ flex: 1, fontSize: 14.5, fontWeight: 500, color: active ? "#1D1D1F" : "rgba(60,60,67,0.75)" }}>{t.label}</span>
      <span style={{
        fontSize: 10, fontFamily: mono, fontWeight: 600, color: active ? GOLD : "rgba(60,60,67,0.3)",
      }}>{i + 1}</span>
    </Pressable>
  );
}

function Sidebar({ open, onClose, tab, setTab }) {
  // swipe right (toward the screen edge) to dismiss, with iOS rubber-banding
  const { offset, dragging, handlers } = useDragDismiss({ onDismiss: onClose, axis: "x", direction: 1, threshold: 70 });
  const WIDTH = 270;
  const translate = open ? offset : WIDTH;
  const dimAmount = open ? Math.max(0, 1 - offset / WIDTH) : 0;

  return (
    <>
      <div onClick={onClose} style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.25)", zIndex: 90,
        opacity: dimAmount, pointerEvents: open ? "auto" : "none",
        transition: dragging ? "none" : `opacity .3s ${EASE_OUT}`,
      }} />
      <div
        {...handlers}
        style={{
          position: "fixed", top: 0, bottom: 0, right: 0, width: WIDTH, zIndex: 91,
          background: "rgba(255,255,255,0.92)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)",
          borderLeft: "1px solid rgba(0,0,0,0.08)",
          boxShadow: "-16px 0 50px rgba(0,0,0,0.12)",
          transform: `translateX(${translate}px)`,
          transition: dragging ? "none" : `transform .42s ${EASE_OUT}`,
          display: "flex", flexDirection: "column", padding: "20px 16px",
          touchAction: "pan-y", WebkitTapHighlightColor: "transparent",
        }}>
        {/* grab handle — signals the drawer is draggable, like an iOS sheet */}
        <div style={{
          position: "absolute", left: 7, top: "50%", transform: "translateY(-50%)",
          width: 4, height: 44, borderRadius: 2, background: "rgba(60,60,67,0.18)",
        }} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: "rgba(60,60,67,0.6)" }}>القائمة</p>
          <Pressable onClick={onClose} scale={0.9} style={{
            width: 28, height: 28, borderRadius: "50%", background: "rgba(120,120,128,0.16)",
            color: "rgba(60,60,67,0.7)", display: "flex", alignItems: "center", justifyContent: "center",
          }}><Icon name="x" size={13} /></Pressable>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {TABS.map((t, i) => (
            <SidebarItem key={t.id} t={t} i={i} active={tab === t.id} open={open} onSelect={() => { setTab(t.id); onClose(); }} />
          ))}
        </div>
        <p style={{ fontSize: 10, color: "rgba(60,60,67,0.3)", marginTop: "auto", paddingTop: 16, textAlign: "center" }}>اسحب لليمين للإغلاق · اختصار 1 - 4</p>
      </div>
    </>
  );
}

function TopHeader({ tab, trades, onMenuClick, onBack, client }) {
  const total = trades.reduce((a, t) => a + (t.pnl || 0), 0);
  const current = TABS.find(t => t.id === tab);
  const initials = (client?.name || "؟").trim().slice(0, 2);
  return (
    <div style={{
      position: "sticky", top: 0, zIndex: 40, background: "rgba(242,242,247,0.82)", backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)", borderBottom: "1px solid rgba(0,0,0,0.08)",
      margin: "-26px -20px 18px", padding: "16px 20px",
    }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Pressable onClick={onBack} scale={0.9} style={{
            width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
            background: "rgba(120,120,128,0.16)", color: "#1D1D1F", flexShrink: 0,
          }}><Icon name="chevronRight" size={16} color="#1D1D1F" /></Pressable>
          <div style={{
            width: 44, height: 44, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 16, fontWeight: 600, color: "#fff", fontFamily: font, background: GOLD, flexShrink: 0,
          }}>{initials}</div>
          <div>
            <p style={{ fontSize: 17, fontWeight: 600, color: "#1D1D1F", letterSpacing: "-.01em" }}>{client?.name || "بدون اسم"}</p>
            <p style={{ fontSize: 12, color: "rgba(60,60,67,0.6)" }}>{client?.email || ""} · {trades.length} صفقة</p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div style={{ textAlign: "left" }}>
            <p style={{ fontSize: 10.5, color: "rgba(60,60,67,0.5)", fontWeight: 500 }}>صافي الربح الإجمالي</p>
            <p style={{ fontSize: 20, fontWeight: 600, color: total >= 0 ? GREEN : RED, fontFamily: mono, letterSpacing: "-.01em" }}>{total >= 0 ? "+" : ""}${total.toFixed(0)}</p>
          </div>
          <Pressable onClick={onMenuClick} scale={0.94} style={{
            display: "flex", alignItems: "center", gap: 8, padding: "9px 15px", borderRadius: 12,
            background: "rgba(120,120,128,0.16)", color: "#1D1D1F",
          }}>
            <Icon name="menu" size={15} color="#1D1D1F" />
            <span style={{ fontSize: 13, fontWeight: 500 }}>{current?.label}</span>
          </Pressable>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   ROOT APP
   ══════════════════════════════════════════════════════════ */
function SkeletonBlock({ h = 120 }) {
  return <div style={{ height: h, borderRadius: 20, background: "linear-gradient(90deg,#e9e9ec,#f5f5f7,#e9e9ec)", backgroundSize: "200% 100%", animation: "skeletonShimmer 1.6s ease-in-out infinite", border: "1px solid rgba(0,0,0,0.06)" }} />;
}
function LoadingSkeleton() {
  return (
    <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 16 }}>
        <SkeletonBlock h={108} /><SkeletonBlock h={108} /><SkeletonBlock h={108} /><SkeletonBlock h={108} />
      </div>
      <SkeletonBlock h={240} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <SkeletonBlock h={180} /><SkeletonBlock h={180} />
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   DATA ADAPTER — maps Firestore trade docs to the shape the tabs expect
   ══════════════════════════════════════════════════════════ */
const MIN_TRADES_FOR_TABS = 5;
function normalizeTrades(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((t, i) => ({
    ...t,
    id: t.id ?? i,
    date: String(t.date || "").slice(0, 10),
    symbol: t.symbol || "—",
    setup: t.setup || "—",
    session: t.session || "—",
    direction: (t.direction === "S" || /short|sell/i.test(String(t.direction || ""))) ? "S" : "L",
    pnl: Number(t.pnl) || 0,
    rr: Number(t.rr) || 0,
    sl: t.sl ? String(t.sl) : "",
    tp: t.tp ? String(t.tp) : "",
    grade: t.grade || "—",
    mistakes: Array.isArray(t.mistakes) ? t.mistakes : [],
    conditions: Array.isArray(t.conditions) ? t.conditions : [],
    lotSize: String(t.lotSize ?? "1"),
    hasImage: !!t.image,
  })).filter(t => t.date).sort((a, b) => b.date.localeCompare(a.date));
}

function NeedMoreData({ count }) {
  return (
    <div style={{ maxWidth: 560, margin: "40px auto 0" }}>
      <Panel>
        <InsufficientData needed={MIN_TRADES_FOR_TABS} current={count} label="هذا التاب يحتاج عدداً أكبر من الصفقات ليعطي نتائج موثوقة" />
      </Panel>
    </div>
  );
}

function ProfilePage({ client: c, onBack }) {
  const trades = useMemo(() => normalizeTrades(c?.trades), [c]);
  const [tab, setTab] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);


  const needMore = tab !== "trades" && trades.length < MIN_TRADES_FOR_TABS;

  return (
    <div style={{ minHeight: "100vh", background: "#F2F2F7", fontFamily: font, color: "#1D1D1F", padding: "26px 20px 60px", position: "relative" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@300;400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        *{box-sizing:border-box}
        @keyframes popIn{from{opacity:0;transform:scale(.92) translateY(-2px)}to{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes sheetIn{from{opacity:0;transform:translateY(24px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
        html{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
        body{overscroll-behavior-y:none}
        *{-webkit-tap-highlight-color:transparent}
        button,[role="button"]{touch-action:manipulation;user-select:none;-webkit-user-select:none}
        input,select,textarea{font-family:inherit;-webkit-appearance:none;appearance:none;border-radius:10px}
        input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible{
          outline:none;box-shadow:0 0 0 4px rgba(0,122,255,0.28)
        }
        .responsive-table-wrap,.responsive-cards-wrap,[style*="overflow"]{-webkit-overflow-scrolling:touch}
        tbody tr{transition:background-color .15s cubic-bezier(0.25,0.1,0.25,1)}
        tbody tr:active{background-color:rgba(0,122,255,0.08)!important}
        @media (prefers-reduced-motion: reduce){
          *,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}
        }
        @keyframes iconPulse{0%,100%{transform:scale(1);filter:brightness(1)}50%{transform:scale(1.08);filter:brightness(1.25)}}
        @keyframes ringPulse{0%{transform:scale(.85);opacity:.7}70%{transform:scale(1.55);opacity:0}100%{opacity:0}}
        @keyframes dashFlow{to{stroke-dashoffset:-40}}
        @keyframes skeletonShimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
        ::-webkit-scrollbar{height:8px;width:8px} ::-webkit-scrollbar-thumb{background:rgba(120,120,128,0.4);border-radius:4px}
        .responsive-cards-wrap{display:none}
        @media (max-width:680px){
          .responsive-table-wrap{display:none}
          .responsive-cards-wrap{display:flex;flex-direction:column;gap:10px}
        }
        @media print{
          @page{ size: A4; margin: 13mm; }
          body *{visibility:hidden !important}
          .print-area, .print-area *{visibility:visible !important}
          .print-area{
            position:absolute !important; left:0; top:0;
            width:100% !important; max-width:100% !important;
            box-shadow:none !important; border:none !important;
            padding:0 !important; border-radius:0 !important;
          }
          .print-area > div{ padding: 0 !important; }
          .no-print{display:none !important}
        }
        .print-area, .print-area * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>

      <div style={{ position: "relative", zIndex: 1 }}>
        <TopHeader tab={tab} trades={trades} client={c} onBack={onBack} onMenuClick={() => setSidebarOpen(true)} />
        <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} tab={tab} setTab={setTab} />

        {needMore ? <NeedMoreData count={trades.length} /> : (
          <>
            {tab === "overview" && <OverviewTab trades={trades} />}
            {tab === "trades" && <TradesTab trades={trades} />}
            {tab === "analysis" && <AnalysisTab trades={trades} />}
            {tab === "psychology" && <PsychologyTab trades={trades} motivations={c?.motivations} />}
          </>
        )}
      </div>
    </div>
  );
}

class ProfileErrorBoundary extends React.Component{
  constructor(props){super(props);this.state={error:null};}
  static getDerivedStateFromError(error){return{error};}
  componentDidCatch(error,info){console.error("ProfilePage crashed:",error,info);}
  render(){
    if(this.state.error){
      return(
        <div style={{minHeight:"100vh",background:"#0C0A08",color:"#fff",fontFamily:"'Outfit',sans-serif",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:16,padding:24,textAlign:"center"}}>
          <div style={{fontSize:50}}>⚠️</div>
          <p style={{fontSize:18,fontWeight:800,color:"#f87171"}}>حصل خطأ أثناء عرض بيانات هذا العميل</p>
          <p style={{fontSize:13,color:"rgba(255,255,255,0.5)",maxWidth:520,fontFamily:"monospace",direction:"ltr"}}>{String(this.state.error?.message||this.state.error)}</p>
          <p style={{fontSize:12,color:"rgba(255,255,255,0.35)"}}>الأغلب سبب الخطأ بيانات ناقصة أو غير سليمة بحساب هذا العميل تحديداً (مثال: حقل trades غير محفوظ كـ array).</p>
          <button className="btn-hover" onClick={this.props.onBack} style={{background:"rgba(217,119,6,0.15)",color:"#FCD34D",border:"1px solid rgba(217,119,6,0.3)",borderRadius:12,padding:"10px 24px",cursor:"pointer",fontWeight:700,fontFamily:"inherit"}}>رجوع لقائمة العملاء</button>
        </div>
      );
    }
    return this.props.children;
  }
}

/* ══════════════════════════════════════════════════════ */
/*  MAIN ADMIN DASHBOARD                                  */
/* ══════════════════════════════════════════════════════ */
export default function AdminPage({user,onBack}){
  const [clients,setClients]=useState([]);
  const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState("");
  const [sort,setSort]=useState("score");
  const [selected,setSelected]=useState(null);
  const [error,setError]=useState("");
  const [view,setView]=useState("grid");

  if(!isAdmin(user))return(
    <div style={{minHeight:"100vh",background:"#0C0A08",display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:16,fontFamily:"'Outfit',sans-serif"}}>
      <style>{CSS}</style>
      <div style={{fontSize:60}}>🚫</div>
      <p style={{color:"#ef4444",fontSize:18,fontWeight:800}}>غير مصرح لك</p>
      <button className="btn-hover" onClick={onBack} style={{background:"rgba(217,119,6,0.15)",color:"#FCD34D",border:"1px solid rgba(217,119,6,0.3)",borderRadius:12,padding:"10px 24px",cursor:"pointer",fontWeight:700,fontFamily:"inherit"}}>رجوع</button>
    </div>
  );

  useEffect(()=>{loadClients();},[]);

  async function loadClients(){
    setLoading(true);setError("");
    try{
      const snap=await getDocs(collection(db,"users"));
      const list=[];
      snap.forEach(doc=>{
        const d=doc.data();
        const safeTrades=Array.isArray(d.trades)?d.trades:[];
        const safeMotivations=Array.isArray(d.motivations)?d.motivations:[];
        const stats=calcStats(safeTrades);
        list.push({uid:doc.id,name:d.name||"بدون اسم",email:d.email||"",phone:d.phone||"",createdAt:d.createdAt?.toDate?.()||null,trades:safeTrades,motivations:safeMotivations,...stats});
      });
      setClients(list);
    }catch(e){setError("خطأ: "+e.message);}
    setLoading(false);
  }

  if(selected)return(
    <ProfileErrorBoundary onBack={()=>setSelected(null)}>
      <ProfilePage client={selected} onBack={()=>setSelected(null)}/>
    </ProfileErrorBoundary>
  );

  const filtered=clients
    .filter(c=>c.name.toLowerCase().includes(search.toLowerCase())||c.email.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b)=>sort==="score"?b.score-a.score:sort==="wr"?b.wr-a.wr:sort==="trades"?b.count-a.count:a.name.localeCompare(b.name));

  const totalPnl=clients.reduce((s,c)=>s+(c.total||0),0);
  const avgScore=clients.length?Math.round(clients.reduce((s,c)=>s+c.score,0)/clients.length):0;
  const avgWR=clients.length?Math.round(clients.reduce((s,c)=>s+c.wr,0)/clients.length):0;
  const eliteCount=clients.filter(c=>c.score>=70).length;
  const totalTrades=clients.reduce((s,c)=>s+c.count,0);

  return(
    <div style={{minHeight:"100vh",background:"#0C0A08",color:"#fff",fontFamily:"'Outfit',sans-serif",direction:"rtl",position:"relative"}}>
      <style>{CSS}</style>
      <Starfield count={70}/>

      {/* ── SIDEBAR-STYLE HEADER ── */}
      <div style={{background:"linear-gradient(180deg,#170F08 0%,#120A04 100%)",borderBottom:"1px solid rgba(217,119,6,0.08)",position:"relative",zIndex:1}}>
        {/* top bar */}
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"16px 28px",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
          <div style={{display:"flex",alignItems:"center",gap:14}}>
            <div className="pulse-slow" style={{width:42,height:42,borderRadius:12,background:"linear-gradient(135deg,#D97706,#F59E0B)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,boxShadow:"0 0 20px rgba(217,119,6,0.4)"}}>🛡️</div>
            <div>
              <h1 style={{fontSize:18,fontWeight:900,color:"#fff",letterSpacing:"-.02em",lineHeight:1}}>OHM Admin</h1>
              <p style={{fontSize:10,color:"rgba(217,119,6,0.6)",fontWeight:600,letterSpacing:".06em",textTransform:"uppercase",marginTop:2}}>Control Center</p>
            </div>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <div style={{width:8,height:8,borderRadius:"50%",background:"#10b981",boxShadow:"0 0 8px #10b981",animation:"pulse2 2s infinite"}}/>
            <span style={{fontSize:11,color:"rgba(255,255,255,0.35)",marginLeft:4,fontWeight:500}}>{clients.length} clients online</span>
            <button className="btn-hover" onClick={onBack} style={{background:"rgba(217,119,6,0.1)",border:"1px solid rgba(217,119,6,0.2)",borderRadius:10,padding:"7px 16px",color:"#FCD34D",fontSize:12,fontWeight:700,fontFamily:"inherit",marginRight:4}}>← App</button>
            <button className="btn-hover" onClick={()=>logoutUser()} style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.2)",borderRadius:10,padding:"7px 16px",color:"#f87171",fontSize:12,fontWeight:700,fontFamily:"inherit"}}>Logout</button>
          </div>
        </div>

        {/* KPI row */}
        {!loading&&clients.length>0&&(
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:0,borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
            {[
              {l:"Total Clients",v:clients.length,i:"👥",c:"#D97706"},
              {l:"Elite Traders",v:eliteCount,i:"🏆",c:"#f59e0b"},
              {l:"Avg Score",v:avgScore,i:"⚡",c:"#F59E0B"},
              {l:"Avg Win Rate",v:avgWR+"%",i:"🎯",c:"#FB923C"},
              {l:"Total Trades",v:totalTrades,i:"📊",c:"#10b981"},
            ].map(({l,v,i,c},idx)=>(
              <div key={l} style={{padding:"16px 20px",borderLeft:idx>0?"1px solid rgba(255,255,255,0.04)":"none",position:"relative",overflow:"hidden"}}>
                <div style={{position:"absolute",top:0,left:0,right:0,height:2,background:`linear-gradient(90deg,transparent,${c}60,transparent)`}}/>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8}}>
                  <span style={{fontSize:14}}>{i}</span>
                  <span style={{fontSize:9,color:"rgba(255,255,255,0.3)",fontWeight:700,textTransform:"uppercase",letterSpacing:".08em"}}>{l}</span>
                </div>
                <p style={{fontSize:24,fontWeight:900,color:c,fontFamily:"'JetBrains Mono',monospace",lineHeight:1}}>{v}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── SEARCH + CONTROLS ── */}
      <div style={{padding:"16px 28px",background:"rgba(0,0,0,0.3)",borderBottom:"1px solid rgba(255,255,255,0.04)",display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",position:"relative",zIndex:1}}>
        <div style={{flex:1,minWidth:200,position:"relative"}}>
          <span style={{position:"absolute",right:14,top:"50%",transform:"translateY(-50%)",color:"rgba(255,255,255,0.2)",fontSize:13}}>🔍</span>
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث باسم أو إيميل..."
            style={{width:"100%",background:"rgba(255,255,255,0.03)",border:"1px solid #3A2E1F",borderRadius:10,padding:"9px 40px 9px 14px",color:"#fff",fontSize:13,fontFamily:"inherit"}}/>
        </div>

        <div style={{display:"flex",gap:6}}>
          {[
            {k:"score",l:"Score",ic:<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill="currentColor" fillOpacity="0.15"/></svg>},
            {k:"wr",l:"WR",ic:<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8"/><circle cx="12" cy="12" r="4.5" stroke="currentColor" strokeWidth="1.8"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>},
            {k:"trades",l:"Trades",ic:<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M4 19V11M12 19V5M20 19v-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>},
            {k:"name",l:"Name",ic:<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M6 4v16M6 4l4 4M6 4 2 8M14 6h8M14 12h8M14 18h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>},
          ].map(({k,l,ic})=>(
            <button key={k} className="btn-hover" onClick={()=>setSort(k)}
              style={{display:"flex",alignItems:"center",gap:6,background:sort===k?"linear-gradient(135deg,rgba(217,119,6,0.28),#1D1610)":"#171310",color:sort===k?"#FCD34D":"rgba(255,255,255,0.4)",border:`1px solid ${sort===k?"rgba(217,119,6,0.4)":"rgba(255,255,255,0.08)"}`,borderRadius:10,padding:"8px 15px",fontSize:12,fontWeight:700,letterSpacing:".02em",fontFamily:"inherit",whiteSpace:"nowrap"}}>
              <span style={{display:"flex",filter:sort===k?"drop-shadow(0 0 4px #FCD34Daa)":"none"}}>{ic}</span>
              {l}
            </button>
          ))}
        </div>

        <div style={{display:"flex",gap:4}}>
          {[
            {v:"grid",ic:<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2"/><rect x="13" y="3" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2"/><rect x="3" y="13" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2"/><rect x="13" y="13" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="2"/></svg>},
            {v:"list",ic:<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="4" rx="1.2" stroke="currentColor" strokeWidth="1.8"/><rect x="3" y="10" width="18" height="4" rx="1.2" stroke="currentColor" strokeWidth="1.8"/><rect x="3" y="16" width="18" height="4" rx="1.2" stroke="currentColor" strokeWidth="1.8"/></svg>},
          ].map(({v,ic})=>(
            <button key={v} className="btn-hover" onClick={()=>setView(v)} style={{display:"flex",alignItems:"center",justifyContent:"center",background:view===v?"linear-gradient(135deg,rgba(217,119,6,0.28),#1D1610)":"#171310",color:view===v?"#FCD34D":"rgba(255,255,255,0.35)",border:`1px solid ${view===v?"rgba(217,119,6,0.4)":"rgba(255,255,255,0.08)"}`,borderRadius:10,padding:"8px 12px",fontFamily:"inherit"}}>
              {ic}
            </button>
          ))}
          <button className="btn-hover" onClick={loadClients} style={{display:"flex",alignItems:"center",justifyContent:"center",background:"#171310",color:"rgba(255,255,255,0.4)",border:"1px solid #3A2E1F",borderRadius:10,padding:"8px 12px",fontFamily:"inherit"}}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/><path d="M18 3v5h-5M6 21v-5h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
        </div>
      </div>

      {/* ── CONTENT ── */}
      <div style={{padding:"20px 28px 80px",position:"relative",zIndex:1}}>
        {loading&&(
          <div style={{textAlign:"center",padding:80}}>
            <div style={{width:44,height:44,borderRadius:"50%",border:"3px solid rgba(217,119,6,0.1)",borderTopColor:"#D97706",animation:"spin .8s linear infinite",margin:"0 auto 16px"}}/>
            <p style={{color:"rgba(255,255,255,0.25)",fontSize:13,animation:"pulse2 1.5s infinite"}}>جاري تحميل البيانات...</p>
          </div>
        )}

        {error&&<div style={{background:"rgba(239,68,68,0.06)",border:"1px solid rgba(239,68,68,0.15)",borderRadius:14,padding:"16px 20px",color:"#f87171",fontSize:13,marginBottom:16}}>{error}</div>}

        {!loading&&filtered.length===0&&!error&&(
          <div style={{textAlign:"center",padding:80}}>
            <p style={{fontSize:40,marginBottom:12}}>🔍</p>
            <p style={{color:"rgba(255,255,255,0.2)",fontSize:15}}>لا توجد نتائج</p>
          </div>
        )}

        {/* GRID */}
        {view==="grid"&&(
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(320px,1fr))",gap:16}}>
            {filtered.map((c,idx)=>{
              const sc=c.score>=70?"#10b981":c.score>=45?"#f59e0b":"#ef4444";
              return(
                <div key={c.uid} className="card-hover glow-pulse" onClick={()=>setSelected(c)}
                  style={{"--glow":`${sc}45`,background:"#171310",backgroundImage:`radial-gradient(circle at 15% 10%,${sc}0c,transparent 55%)`,backdropFilter:"blur(6px)",WebkitBackdropFilter:"blur(6px)",border:`1px solid ${sc}2e`,borderRadius:20,padding:"20px",overflow:"hidden",position:"relative",animation:`fadeUp .35s ease ${idx*0.04}s both`}}>
                  <div style={{position:"absolute",top:0,left:0,right:0,height:1,background:`linear-gradient(90deg,transparent,${sc}80,transparent)`}}/>

                  {/* header */}
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:16}}>
                    <div style={{display:"flex",alignItems:"center",gap:12}}>
                      <div className="avatar-glow" style={{width:48,height:48,borderRadius:14,background:`linear-gradient(135deg,${sc}25,${sc}08)`,border:`1.5px solid ${sc}35`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,fontWeight:900,color:sc,flexShrink:0,fontFamily:"'JetBrains Mono',monospace"}}>
                        {(c.name||"?")[0].toUpperCase()}
                      </div>
                      <div>
                        <p style={{fontSize:16,fontWeight:800,color:"#fff",letterSpacing:"-.01em"}}>{c.name}</p>
                        <p style={{fontSize:11,color:"rgba(255,255,255,0.3)",marginTop:2}}>{c.email}</p>
                      </div>
                    </div>
                    <div style={{position:"relative",flexShrink:0}}>
                      <ScoreArc score={c.score} size={56}/>
                    </div>
                  </div>

                  {/* stats row */}
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginBottom:14}}>
                    {[
                      {l:"Win Rate",v:c.wr+"%",c:c.wr>=60?"#10b981":c.wr>=40?"#f59e0b":"#ef4444"},
                      {l:"Trades",v:c.count,c:"#F59E0B"},
                      {l:"Avg RR",v:c.avgRR,c:"#f59e0b"},
                    ].map(({l,v,c:col})=>(
                      <div key={l} style={{background:`${col}08`,border:`1px solid ${col}15`,borderRadius:10,padding:"8px 10px",textAlign:"center"}}>
                        <p style={{fontSize:8,color:`${col}70`,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",marginBottom:3}}>{l}</p>
                        <p style={{fontSize:16,fontWeight:900,color:col,fontFamily:"'JetBrains Mono',monospace"}}>{v}</p>
                      </div>
                    ))}
                  </div>

                  {/* bottom row */}
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                    <div>
                      <p style={{fontSize:14,fontWeight:800,color:c.total>=0?"#10b981":"#ef4444",fontFamily:"'JetBrains Mono',monospace"}}>{c.total>=0?"+":""}${c.total?.toFixed(0)}</p>
                      <p style={{fontSize:9,color:"rgba(255,255,255,0.25)",textTransform:"uppercase",letterSpacing:".06em",marginTop:1}}>Total PnL</p>
                    </div>
                    <Sparkline trades={c.trades} w={90} h={28}/>
                    {c.createdAt&&<p style={{fontSize:9,color:"rgba(255,255,255,0.2)"}}>📅{c.createdAt.toLocaleDateString("ar")}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* LIST */}
        {view==="list"&&(
          <div style={{background:"#171310",backdropFilter:"blur(6px)",WebkitBackdropFilter:"blur(6px)",border:"1px solid #3A2E1F",borderRadius:18,overflow:"hidden",boxShadow:"0 12px 40px rgba(0,0,0,0.3)"}}>
            <div style={{display:"grid",gridTemplateColumns:"48px 1fr 90px 80px 80px 80px 100px",gap:12,padding:"10px 20px",borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
              {["","العميل","Score","WR","Trades","PnL",""].map((h,i)=>(
                <span key={i} style={{fontSize:9,color:"rgba(255,255,255,0.25)",fontWeight:700,textTransform:"uppercase",letterSpacing:".08em",textAlign:i>0&&i<6?"center":"right"}}>{h}</span>
              ))}
            </div>
            {filtered.map((c,idx)=>{
              const sc=c.score>=70?"#10b981":c.score>=45?"#f59e0b":"#ef4444";
              return(
                <div key={c.uid} className="row-hover" onClick={()=>setSelected(c)}
                  style={{display:"grid",gridTemplateColumns:"48px 1fr 90px 80px 80px 80px 100px",gap:12,padding:"14px 20px",borderBottom:"1px solid rgba(255,255,255,0.03)",alignItems:"center",animation:`fadeUp .2s ease ${idx*0.03}s both`,cursor:"pointer"}}>
                  <div className="avatar-glow" style={{"--glow":`${sc}55`,width:38,height:38,borderRadius:10,background:`linear-gradient(135deg,${sc}28,${sc}0c)`,border:`1px solid ${sc}35`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:15,fontWeight:900,color:sc,fontFamily:"'JetBrains Mono',monospace"}}>
                    {(c.name||"?")[0].toUpperCase()}
                  </div>
                  <div>
                    <p style={{fontSize:14,fontWeight:700,color:"#fff"}}>{c.name}</p>
                    <p style={{fontSize:11,color:"rgba(255,255,255,0.3)"}}>{c.email}</p>
                  </div>
                  <div style={{textAlign:"center"}}>
                    <p style={{fontSize:16,fontWeight:900,color:sc,fontFamily:"'JetBrains Mono',monospace"}}>{c.score}</p>
                    <p style={{fontSize:8,color:`${sc}60`,textTransform:"uppercase",letterSpacing:".06em"}}>{c.score>=70?"ELITE":c.score>=45?"GOOD":"WEAK"}</p>
                  </div>
                  <p style={{fontSize:15,fontWeight:800,color:c.wr>=60?"#10b981":c.wr>=40?"#f59e0b":"#ef4444",textAlign:"center",fontFamily:"'JetBrains Mono',monospace"}}>{c.wr}%</p>
                  <p style={{fontSize:15,fontWeight:800,color:"#F59E0B",textAlign:"center",fontFamily:"'JetBrains Mono',monospace"}}>{c.count}</p>
                  <p style={{fontSize:14,fontWeight:800,color:c.total>=0?"#10b981":"#ef4444",textAlign:"center",fontFamily:"'JetBrains Mono',monospace"}}>{c.total>=0?"+":""}${c.total?.toFixed(0)}</p>
                  <div style={{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:8}}>
                    <Sparkline trades={c.trades} w={60} h={22}/>
                    <span style={{color:"rgba(217,119,6,0.5)",fontSize:16}}>›</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
