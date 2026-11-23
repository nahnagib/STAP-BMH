'use client';
export default function Brand({inverse=false}) {
 return <div className={'bmh-brand'+(inverse?' inverse':'')}><img src={'/brand/bmh/'+encodeURIComponent(inverse?'BenMussa  Black - small.png':'BenMussa White - small.png')} alt="BMH · BenMussa Holding" width="110" height="52"/><span className="brand-divider"/><div><strong>STAP<span className="brand-dot">.</span></strong><small>Sales target planning</small></div></div>;
}
