import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Activity, ArrowDown, ArrowRight, ArrowUpRight, Bell, BookOpen, CalendarDays, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Clock3, Dumbbell, ExternalLink, Flame, LayoutDashboard, Menu, MoreHorizontal, Pencil, LogOut, LogIn, Plus, Search, Settings2, ShieldCheck, Target, Trash2, TrendingUp, Users, X } from 'lucide-react';
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameMonth, isToday, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useAuth } from '@/components/auth-context';
import { AccountSettings } from '@/components/account-settings';
import { useTraining } from '@/components/training-context';
import { CalendarMesocycleZoom, ProgramMesocycleZoom } from '@/components/mesocycle-zoom';
import { SessionTimer } from '@/components/session-timer';
import { SessionBlocks } from '@/components/session-blocks';
import { PreWorkoutOverview } from '@/components/preworkout-overview';
import { WorkloadPanel, WorkoutStress } from '@/components/workload-panel';
import { WorkoutZoom } from '@/components/workout-zoom';
import {
  applyCompletedStepToWorkout,
  firstIncompleteStepIndex,
  sessionSteps,
  startTimer,
  timerElapsed,
  type StepRestRecord,
} from '@/lib/session-timer';
import {
  BLOCK_LENGTH_OPTIONS,
  DEFAULT_BLOCK_LENGTH,
  age,
  blockAllSets,
  blockDisplayName,
  newBlock,
  newSubExercise,
  cloneWorkout,
  exerciseMax,
  setExerciseMax,
  normalizeBlockLength,
  normalizeExercise,
  type Athlete,
  type Block,
  type Exercise,
  type Program,
  type Scheduled,
  type SubExercise,
  type Workout,
} from '@/lib/training';
import trainingPhoto from '@/assets/training.asset.json';

export type Page = 'Dashboard' | 'Athletes' | 'Calendar' | 'Programs' | 'Workouts' | 'Exercises' | 'Athlete companion' | 'Settings';
const navigation = [
  { name: 'Dashboard', path: '/', icon: LayoutDashboard },
  { name: 'Athletes', path: '/athletes', icon: Users },
  { name: 'Calendar', path: '/calendar', icon: CalendarDays },
  { name: 'Programs', path: '/programs', icon: ClipboardList },
  { name: 'Workouts', path: '/workouts', icon: Dumbbell },
  { name: 'Exercises', path: '/exercises', icon: BookOpen },
] as const;

export function TrainingApp({ page }: { page: Page }) {
  const auth = useAuth();
  const t = useTraining();
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [athleteEditor, setAthleteEditor] = useState<Athlete | 'new' | null>(null);
  const [builder, setBuilder] = useState<Workout | 'new' | null>(null);
  const [programEditor, setProgramEditor] = useState<{ value: Program | 'new'; tab: 'build' | 'zoom' } | null>(null);
  const [assigning, setAssigning] = useState<Program | null>(null);
  const [exerciseEditor, setExerciseEditor] = useState<Exercise | 'new' | null>(null);
  const [session, setSession] = useState<Scheduled | null>(null);
  const [month, setMonth] = useState(new Date(2026, 10, 24));
  const [calendarView, setCalendarView] = useState<'month' | 'mesocycle'>('month');
  const [selectedAthlete, setSelectedAthlete] = useState('1');
  const [athleteFilter, setAthleteFilter] = useState('all');
  const [bw, setBw] = useState('');
  const navigate = useNavigate();
  const athleteView = page === 'Athlete companion';
  const athlete = t.athletes.find(a => a.id === selectedAthlete) ?? t.athletes[0];
  const showNotice = (text: string) => { setNotice(text); };
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    if (auth.isAuthenticated && !auth.demoMode && auth.profile) {
      setSelectedAthlete(auth.profile.id);
    }
  }, [auth.demoMode, auth.isAuthenticated, auth.profile]);
  useEffect(() => { if (window.location.hostname.startsWith('athlete.') && page === 'Dashboard') void navigate({ to: '/athlete' }); }, [navigate, page]);
  const foundAthletes = t.athletes.filter(a => `${a.name} ${a.program} ${a.sport}`.toLowerCase().includes(query.toLowerCase()));
  const todayWorkouts = t.scheduled.filter(w => w.date === '2026-11-25').slice(0, 3);
  const completion = t.scheduled.length ? Math.round(t.scheduled.filter(w => w.completed).length / t.scheduled.length * 100) : 0;
  const firstName = auth.profile?.fullName.trim().split(/\s+/)[0] || 'Coach';
  const accountInitials = auth.profile
    ? auth.profile.fullName.trim().split(/\s+/).map(part => part[0] ?? '').join('').slice(0, 2).toUpperCase() || 'ME'
    : 'CT';
  const pageTitles: Record<Page, { title: string; subtitle: string }> = {
    Dashboard: { title: auth.isAuthenticated ? `Good afternoon, ${firstName}` : 'Good afternoon, Coach', subtitle: 'A little structure. A lot of progress. Let’s get to work.' },
    Athletes: { title: 'Your athletes', subtitle: 'Individual goals. Shared progress.' },
    Calendar: { title: 'Training calendar', subtitle: 'Every session, right where it belongs.' },
    Programs: { title: 'Program library', subtitle: 'Build a plan. Make it personal.' },
    Workouts: { title: 'Workout library', subtitle: 'Your best sessions, ready to go again.' },
    Exercises: { title: 'Exercise library', subtitle: 'One movement. One source of truth.' },
    'Athlete companion': { title: 'Let’s put in the reps.', subtitle: 'Your training. Your progress. One session at a time.' },
    Settings: { title: 'Workspace settings', subtitle: 'Your coaching workspace, connected.' },
  };
  const heading = pageTitles[page];

  return <div className="app-shell">
    <aside className={`sidebar ${menu ? 'open' : ''}`}>
      <Link to="/" className="brand" aria-label="reps.icu home"><span className="brand-mark"><i /><i /><i /><i /></span>reps<span className="text-muted-foreground">.icu</span></Link>
      <div className="workspace"><div className="bg-ink text-ink-foreground rounded h-8 w-8 grid place-items-center"><Dumbbell size={15} /></div><div className="flex-1"><p className="text-[11px] font-bold">Coach workspace</p><p className="text-[9px] text-muted-foreground mt-1">Personal coaching</p></div><ChevronDown size={13} /></div>
      <p className="nav-label">Workspace</p>
      <nav aria-label="Main navigation">{navigation.map(item => <Link key={item.path} to={item.path} onClick={() => setMenu(false)} className={`nav-item ${page === item.name ? 'active' : ''}`}><item.icon /><span>{item.name}</span>{item.name === 'Athletes' && <span className="nav-count">{t.athletes.length}</span>}</Link>)}</nav>
      <div className="sidebar-foot"><p className="nav-label">Your training</p><Link to="/athlete" className={`nav-item ${athleteView ? 'active' : ''}`}><Activity /><span>Athlete view</span><ExternalLink size={12} className="ml-auto" /></Link><Link to="/settings" className={`nav-item ${page === 'Settings' ? 'active' : ''}`}><Settings2 /><span>Settings</span></Link><Button variant="ghost" className="nav-item w-full justify-start" onClick={() => showNotice('For support, contact your coach or workspace administrator.')}><CircleHelp />Help & support</Button><div className="preview-note flex gap-2 items-center"><span className={`h-1.5 w-1.5 rounded-full ${auth.isAuthenticated && !auth.demoMode ? 'bg-success' : 'bg-primary'}`} />{auth.isAuthenticated ? (auth.demoMode ? 'Signed in · sample demo on' : 'Supabase connected · live') : 'Preview workspace · sample data'}</div><div className="account">{auth.isAuthenticated && auth.profile ? <div className="avatar mint">{accountInitials}</div> : <Avatar athlete={t.athletes.find(a => a.id === '6')} />}<div className="flex-1 min-w-0"><strong className="truncate block">{auth.isAuthenticated && auth.profile ? auth.profile.fullName : 'Sample coach'}</strong><small>{auth.isAuthenticated && auth.profile ? (auth.profile.role === 'coach' ? 'Coach account' : 'Athlete account') : 'Demo · not signed in'}</small></div><Button variant="ghost" size="icon" title="Workspace settings" asChild><Link to="/settings"><MoreHorizontal /></Link></Button></div></div>
    </aside>
    {menu && <div className="fixed inset-0 z-10 bg-ink/30" onClick={() => setMenu(false)} />}
    <div className="main-shell"><header className="topbar"><div className="flex items-center gap-3"><Button className="mobile-menu" variant="ghost" size="icon" aria-label="Open navigation" onClick={() => setMenu(!menu)}><Menu /></Button><div className="topbar-title"><span>{athleteView ? 'Athlete workspace' : 'Coach workspace'}</span><ChevronRight size={12} className="inline mx-3 text-muted-foreground" />{athleteView ? 'My training' : page}</div></div><div className="topbar-tools"><label className="topbar-search"><Search size={15} /><input placeholder="Search your workspace…" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search workspace" /></label>{(!auth.isAuthenticated || auth.isCoach) && <Button variant="outline" size="sm" asChild><Link to={athleteView ? '/' : '/athlete'}><Activity size={13} />{athleteView ? 'Coach view' : 'Athlete view'}<ChevronDown size={12} /></Link></Button>}<Button variant="ghost" size="icon" title="Notifications" onClick={() => showNotice('You’re all caught up. No new notifications.')}><Bell size={17} /></Button>{auth.isAuthenticated && auth.profile ? (<><Button variant="outline" size="sm" asChild><Link to="/settings">{firstName}</Link></Button><Button variant="ghost" size="sm" aria-label="Sign out" onClick={() => void auth.signOut()}><LogOut size={15} />Log Out</Button></>) : (<><Button variant="outline" size="sm" asChild><Link to="/auth"><LogIn size={13} />Sign In</Link></Button><Button variant="ghost" size="icon" title="Account access" aria-label="Account access" asChild><Link to="/auth"><LogOut size={16} /></Link></Button></>)}</div></header>
    <main className="page-content"><div className="page-heading"><div><h1>{heading.title}{page === 'Dashboard' && <span className="text-primary">.</span>}</h1><p>{heading.subtitle}</p></div><div className="heading-actions">{page === 'Dashboard' && <><Button variant="outline" size="sm" className="date-button" asChild><Link to="/calendar"><CalendarDays />Nov 24, 2026</Link></Button><Button size="sm" onClick={() => setAthleteEditor('new')}><Plus />Add athlete</Button></>}{page === 'Athletes' && <Button onClick={() => setAthleteEditor('new')}><Plus />Add athlete</Button>}{page === 'Programs' && <Button onClick={() => setProgramEditor({ value: 'new', tab: 'build' })}><Plus />New program</Button>}{page === 'Workouts' && <Button onClick={() => setBuilder('new')}><Plus />New workout</Button>}{page === 'Exercises' && <Button onClick={() => setExerciseEditor('new')}><Plus />Add exercise</Button>}</div></div>

    {page === 'Dashboard' && <>
      <section className="hero"><img src={trainingPhoto.url} alt="Athlete deadlifting in a strength training gym" /><div className="hero-content"><div className="hero-eyebrow"><span className="h-1.5 w-1.5 rounded-full bg-primary" />BUILT FOR THE WORK</div><h2>Better coaching.<br />Stronger athletes.</h2><p>Keep your athletes moving forward, one rep at a time.</p><Button size="sm" onClick={() => setProgramEditor({ value: 'new', tab: 'build' })}>Build a program<ArrowUpRight /></Button></div><span className="hero-tag">Consistency changes everything.</span></section>
      <div className="stats-grid"><Stat icon={<Users size={15} />} label="Active athletes" value={`${t.athletes.length}`} note={<><em>All active</em> in your workspace</>} /><Stat icon={<ClipboardList size={15} />} label="Active programs" value={`${t.programs.length}`} note={<><em>{t.programs.reduce((s,p)=>s+p.weeks,0)} weeks</em> of programmed training</>} /><Stat icon={<CheckCheck size={15} />} label="Sessions completed" value={`${t.scheduled.filter(w=>w.completed).length}`} note={<>of {t.scheduled.length} scheduled sessions</>} /><Stat icon={<TrendingUp size={15} />} label="Completion rate" value={`${completion}%`} note={<><em>Keep showing up</em> · all scheduled sessions</>} /></div>
      <div className="dashboard-grid"><section><SectionHeading title="Your athletes" subtitle="A quick look at who’s putting in the work." action={<Button variant="ghost" size="sm" asChild><Link to="/athletes">View all<ArrowRight /></Link></Button>} /><AthleteTable athletes={foundAthletes.slice(0,5)} onEdit={setAthleteEditor} scheduled={t.scheduled} compact /><div className="table-footer">Showing {Math.min(5,foundAthletes.length)} of {t.athletes.length} athletes</div></section><section><SectionHeading title="Upcoming sessions" subtitle="Wednesday, November 25" action={<Button variant="ghost" size="icon" title="View calendar" asChild><Link to="/calendar"><CalendarDays /></Link></Button>} /><div className="schedule-list">{todayWorkouts.map((w,i)=><div key={w.id} className="schedule-item"><span className="schedule-time">{['8:00 AM','10:00 AM','4:30 PM'][i]}</span><span className="schedule-line" /><div><strong>{w.name}</strong><small>{t.athletes.find(a=>a.id===w.athleteId)?.name} · {w.blocks.length} exercises</small></div><Button variant="ghost" size="icon" className="schedule-end" title={`Open ${w.name}`} onClick={()=>setSession(structuredClone(w))}><ChevronRight /></Button></div>)}</div><Button variant="outline" className="w-full mt-3" size="sm" asChild><Link to="/calendar">Open calendar<ArrowRight /></Link></Button></section></div>
      <section className="lower-heading"><SectionHeading title="Your program library" subtitle="Good programming starts with a solid foundation." action={<Button variant="ghost" size="sm" asChild><Link to="/programs">View library<ArrowRight /></Link></Button>} /><div className="program-grid">{t.programs.slice(0,3).map(p=><ProgramCard key={p.id} program={p} onEdit={()=>setProgramEditor({ value: p, tab: 'build' })} onZoom={()=>setProgramEditor({ value: p, tab: 'zoom' })} onAssign={()=>setAssigning(p)} />)}</div></section>
    </>}

    {page === 'Athletes' && <><div className="filter-row"><SearchField query={query} onChange={setQuery} placeholder="Search athletes…" /><span className="text-xs text-muted-foreground">{foundAthletes.length} athletes</span></div><AthleteTable athletes={foundAthletes} onEdit={setAthleteEditor} scheduled={t.scheduled} /></>}
    {page === 'Programs' && <><SearchField query={query} onChange={setQuery} placeholder="Search programs…" /><div className="program-grid mt-6">{t.programs.filter(p=>p.name.toLowerCase().includes(query.toLowerCase())).map(p=><ProgramCard key={p.id} program={p} onEdit={()=>setProgramEditor({ value: p, tab: 'build' })} onZoom={()=>setProgramEditor({ value: p, tab: 'zoom' })} onAssign={()=>setAssigning(p)} />)}</div></>}
    {page === 'Workouts' && <><SearchField query={query} onChange={setQuery} placeholder="Search workouts…" /><div className="program-grid mt-6">{t.workouts.filter(w=>w.name.toLowerCase().includes(query.toLowerCase())).map(w=><div className="program-card" key={w.id}><div className="program-category"><div className="program-icon"><Dumbbell size={17} /></div><span>{w.category}</span></div><h3>{w.name}</h3><p>{w.blocks.length} blocks · {w.blocks.reduce((s,b)=>s+blockAllSets(b).length,0)} sets</p><div className="mt-4 text-[11px] text-muted-foreground leading-6">{w.blocks.map(b=>blockDisplayName(b)).join(' / ')}</div><div className="program-bottom"><span>Workout template</span><Button variant="ghost" size="sm" onClick={()=>setBuilder(structuredClone(w))}>Edit workout<ArrowRight /></Button></div></div>)}</div></>}
    {page === 'Exercises' && <><div className="filter-row"><SearchField query={query} onChange={setQuery} placeholder="Search movements…" /><span className="text-xs text-muted-foreground">{t.exercises.length} canonical movements</span></div><div className="table-wrap"><table className="athlete-table"><thead><tr><th>Movement</th><th>E / M tier</th><th>Laterality</th><th>Effort mode</th><th>DE subtype</th><th>Plyo rating</th><th /></tr></thead><tbody>{t.exercises.filter(e=>e.name.toLowerCase().includes(query.toLowerCase())).map(e=><tr key={e.name}><td><div className="flex items-center gap-3"><Dumbbell size={15} className="text-muted-foreground" /><strong>{e.name}</strong></div></td><td>{e.eTier} / {e.mTier}</td><td>{e.unilateral?'Unilateral':'Bilateral'}</td><td>{e.effort}</td><td>{e.deSubType}</td><td>{e.plyo || '—'}</td><td><Button variant="ghost" size="icon" title={`Edit ${e.name}`} onClick={()=>setExerciseEditor(e)}><MoreHorizontal /></Button></td></tr>)}</tbody></table></div></>}

    {(page === 'Calendar' || athleteView) && <>
      {athleteView && athlete && <><div className="athlete-overview"><Avatar athlete={athlete} /><div className="flex-1"><h2 className="font-bold text-lg">{athlete.name}</h2><p className="text-xs text-muted-foreground mt-1">{athlete.program}</p><p className="text-xs text-muted-foreground mt-2">{age(athlete.dob)} years · Birthday {format(parseISO(athlete.dob),'MMM d, yyyy')}</p></div><div><span className="text-[10px] text-muted-foreground">CURRENT BODYWEIGHT</span><p className="text-2xl font-bold mt-1">{athlete.bodyweight} <span className="text-sm text-muted-foreground font-normal">{athlete.unit}</span></p></div><form onSubmit={e=>{e.preventDefault();const weight=Number(bw);if(weight>0){t.logBodyweight(athlete,weight);setBw('');showNotice('Bodyweight logged in this preview session.');}}} className="flex gap-2"><input className="input w-24" type="number" min="1" step="0.1" placeholder={athlete.unit} value={bw} onChange={e=>setBw(e.target.value)} required aria-label="New bodyweight" /><Button size="sm" type="submit"><Plus />Log weight</Button></form></div>{t.bodyweights.filter(l=>l.athleteId===athlete.id).map((l,i)=><p className="bodyweight-history mb-4" key={i}>{l.date} · {l.weight} {l.unit}</p>)}</>}
      <div className="calendar-toolbar">
        <div className="flex items-center gap-3 flex-wrap">
          {calendarView === 'month' ? (
            <>
              <h2 className="font-bold text-lg">{format(month,'MMMM yyyy')}</h2>
              <Button variant="outline" size="icon" title="Previous month" onClick={()=>setMonth(addMonths(month,-1))}><ChevronLeft /></Button>
              <Button variant="outline" size="icon" title="Next month" onClick={()=>setMonth(addMonths(month,1))}><ChevronRight /></Button>
              <Button variant="outline" size="sm" onClick={()=>setMonth(new Date())}>Today</Button>
            </>
          ) : (
            <h2 className="font-bold text-lg">Mesocycle zoom</h2>
          )}
          <div className="view-toggle" role="group" aria-label="Calendar view">
            <Button type="button" variant={calendarView==='month'?'default':'outline'} size="sm" onClick={()=>setCalendarView('month')}>Month</Button>
            <Button type="button" variant={calendarView==='mesocycle'?'default':'outline'} size="sm" onClick={()=>setCalendarView('mesocycle')}>Mesocycle zoom</Button>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <select className="input w-auto max-w-48" value={athleteView?selectedAthlete:(calendarView==='mesocycle'&&athleteFilter==='all'?(t.athletes[0]?.id??''):athleteFilter)} aria-label={athleteView?'Preview athlete':'Filter athlete'} onChange={e=>athleteView?setSelectedAthlete(e.target.value):setAthleteFilter(e.target.value)}>
            {!athleteView&&calendarView==='month'&&<option value="all">All athletes</option>}
            {t.athletes.map(a=><option key={a.id} value={a.id}>{a.name}{a.sport==='Self-coached'?' (me)':''}</option>)}
          </select>
          {!athleteView&&<Button size="sm" onClick={()=>setAssigning(t.programs[0]??null)}><Plus />Assign program</Button>}
        </div>
      </div>
      {calendarView === 'month' ? (
        <div className="calendar"><div className="calendar-grid">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=><div className="weekday" key={day}>{day}</div>)}</div><div className="calendar-grid">{calendarDates(month).map(date=>{const dateString=format(date,'yyyy-MM-dd');const events=t.scheduled.filter(w=>w.date===dateString&&(athleteView?w.athleteId===selectedAthlete:athleteFilter==='all'||w.athleteId===athleteFilter));return <div className={`calendar-cell ${isSameMonth(date,month)?'':'outside'}`} key={dateString}><span className={isToday(date)?'today':''}>{format(date,'d')}</span>{events.map(w=><Button key={w.id} variant="ghost" className={`calendar-workout ${w.completed?'workout-completed':''}`} onClick={()=>setSession(structuredClone(w))}>{w.completed&&<Check size={10} className="inline mr-1" />}{w.name}<small>{t.athletes.find(a=>a.id===w.athleteId)?.name}</small></Button>)}</div>;})}</div></div>
      ) : (() => {
        const targetId = athleteView ? selectedAthlete : (athleteFilter === 'all' ? (t.athletes[0]?.id ?? '') : athleteFilter);
        const targetAthlete = t.athletes.find(a => a.id === targetId);
        return <CalendarMesocycleZoom sessions={t.scheduled.filter(w => w.athleteId === targetId)} athlete={targetAthlete} programs={t.programs} onOpenSession={w => setSession(w)} />;
      })()}
      {(() => {
        const targetId = athleteView ? selectedAthlete : athleteFilter === 'all' ? t.athletes[0]?.id : athleteFilter;
        const target = t.athletes.find(a => a.id === targetId);
        return target ? <WorkloadPanel athlete={target} sessions={t.scheduled} viewerRole={athleteView ? 'athlete' : 'coach'} /> : null;
      })()}
    </>}
    {page === 'Settings' && <AccountSettings onNotice={showNotice} />}
    <footer className="page-footer"><span>reps.icu <span className="mx-2">/</span> Built for the work.</span><span className="flex items-center gap-1.5"><span className="h-1 w-1 rounded-full bg-success" />Every rep counts.</span></footer>
    </main></div>
    {notice&&<div role="status" className="fixed bottom-6 right-6 left-6 sm:left-auto sm:max-w-sm z-50 border border-border bg-card rounded-md p-4 shadow-lg text-xs flex items-center gap-3"><Check size={16} className="text-success shrink-0" />{notice}<Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={()=>setNotice('')}><X /></Button></div>}
    {athleteEditor&&<AthleteEditor value={athleteEditor} onClose={()=>setAthleteEditor(null)} onSave={a=>{t.saveAthlete(a);setAthleteEditor(null);showNotice('Athlete saved in this preview session.');}} />}
    {builder&&<WorkoutBuilder value={builder} onClose={()=>setBuilder(null)} onSave={(w,destination)=>{
      if(!destination || destination.library)t.setWorkouts(prev=>prev.some(v=>v.id===w.id)?prev.map(v=>v.id===w.id?cloneWorkout(w):v):[...prev,cloneWorkout(w)]);
      if(destination?.programId)t.setPrograms(prev=>prev.map(p=>p.id===destination.programId?{...p,days:[...p.days,{day:destination.day,workout:cloneWorkout(w)}]}:p));
      setBuilder(null);showNotice(destination?.programId?'Workout saved to the selected program day.':'Workout saved to your library.');
    }} /> }
    {programEditor&&<ProgramEditor value={programEditor.value} initialTab={programEditor.tab} onClose={()=>setProgramEditor(null)} onSave={p=>{t.setPrograms(prev=>prev.some(v=>v.id===p.id)?prev.map(v=>v.id===p.id?p:v):[...prev,p]);setProgramEditor(null);showNotice('Program saved to your library.');}} />}
    {assigning&&<AssignDialog value={assigning} onClose={()=>setAssigning(null)} onSave={(p,a,date)=>{t.assign(p,a,date);setAssigning(null);showNotice(`${p.name} assigned to ${a.name}.`);}} />}
    {exerciseEditor&&<ExerciseEditor value={exerciseEditor} onClose={()=>setExerciseEditor(null)} onSave={e=>{const old=exerciseEditor==='new'?null:exerciseEditor.name;t.setExercises(prev=>old?prev.map(v=>v.name===old?e:v):[...prev,e]);setExerciseEditor(null);showNotice('Exercise saved.');}} />}
    {session&&<SessionDialog key={session.id} value={session} viewerRole={athleteView ? 'athlete' : 'coach'} onUpdate={t.updateScheduled} onOpen={w=>setSession(w)} onClose={()=>setSession(null)} onSave={w=>{t.updateScheduled(w);setSession(null);showNotice(w.completed?'Session completed. Great work!':'Workout progress saved.');}} />}
  </div>;
}

function Avatar({ athlete }: { athlete: Athlete | undefined }) { return <div className={`avatar ${athlete?.color??'mint'}`}>{athlete?.initials??'CT'}</div>; }
function Stat({ icon,label,value,note }: { icon:ReactNode;label:string;value:string;note:ReactNode }) { return <div className="stat"><div className="stat-top"><span>{label}</span><div className="stat-icon">{icon}</div></div><div className="stat-value">{value}</div><p className="stat-note">{note}</p></div>; }
function SectionHeading({title,subtitle,action}:{title:string;subtitle:string;action:ReactNode}) { return <div className="section-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }
function SearchField({query,onChange,placeholder}:{query:string;onChange:(q:string)=>void;placeholder:string}) { return <div className="search-field"><Search /><input className="input" aria-label={placeholder} placeholder={placeholder} value={query} onChange={e=>onChange(e.target.value)} /></div>; }
function AthleteTable({athletes,onEdit,scheduled,compact=false}:{athletes:Athlete[];onEdit:(a:Athlete)=>void;scheduled:Scheduled[];compact?:boolean}) { return <div className="table-wrap"><table className="athlete-table"><thead><tr><th>Athlete</th><th className="hide-mobile">Program</th>{!compact&&<th>Bodyweight</th>}<th>Status</th><th className="hide-mobile">This week</th><th /></tr></thead><tbody>{athletes.map(a=>{const sessions=scheduled.filter(w=>w.athleteId===a.id);const done=sessions.filter(w=>w.completed).length;return <tr key={a.id}><td><div className="person"><Avatar athlete={a} /><div><strong>{a.name}</strong><small>{compact?a.sport:`${age(a.dob)} years · ${format(parseISO(a.dob),'MMM d')}`}</small></div></div></td><td className="hide-mobile text-[10px]">{a.program}</td>{!compact&&<td>{a.bodyweight} {a.unit}</td>}<td><span className="badge-status">Active</span></td><td className="hide-mobile"><div className="progress-track"><div className="progress-bars">{[0,1,2].map(i=><i key={i} className={i<done?'filled':''} />)}</div><span>{Math.min(done,3)}/3</span></div></td><td><Button variant="ghost" size="icon" title={`Edit athlete: ${a.name}`} aria-label={`Edit athlete: ${a.name}`} onClick={()=>onEdit(structuredClone(a))}><Pencil /></Button></td></tr>;})}</tbody></table>{!athletes.length&&<div className="empty-state"><Users /><h3>No athletes found</h3>Try a different search.</div>}</div>; }
function ProgramCard({program,onEdit,onZoom,onAssign}:{program:Program;onEdit:()=>void;onZoom:()=>void;onAssign:()=>void}) { return <div className="program-card"><div className="program-category"><div className="program-icon"><ClipboardList size={17} /></div><span>{program.category}</span><Button variant="ghost" size="icon" title={`Edit ${program.name}`} onClick={onEdit}><MoreHorizontal /></Button></div><h3>{program.name}</h3><p>{program.weeks} weeks <span className="mx-1.5">·</span>{program.blockLength}-week block <span className="mx-1.5">·</span>{program.days.length} sessions</p><div className="program-bottom"><Button variant="ghost" size="sm" onClick={onZoom}>Zoom mesocycle</Button><Button variant="ghost" size="sm" onClick={onAssign}>Assign<ArrowUpRight /></Button></div></div>; }
function calendarDates(month:Date) { const start=startOfWeek(startOfMonth(month),{weekStartsOn:1});const end=endOfWeek(endOfMonth(month),{weekStartsOn:1});const dates:Date[]=[];for(let date=start;date<=end;date=addDays(date,1))dates.push(date);return dates; }
function Modal({title,description,onClose,children,wide=false}:{title:string;description:string;onClose:()=>void;children:ReactNode;wide?:boolean}) { return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className={wide?'modal-wide':''}><DialogTitle>{title}</DialogTitle><DialogDescription className="dialog-subtitle">{description}</DialogDescription>{children}</DialogContent></Dialog>; }
function Field({label,children}:{label:string;children:ReactNode}) { return <label><span className="input-label">{label}</span>{children}</label>; }

function AthleteEditor({value,onClose,onSave}:{value:Athlete|'new';onClose:()=>void;onSave:(a:Athlete)=>void}) {
  const t=useTraining();
  const [form,setForm]=useState<Athlete>(()=>value==='new'?{id:crypto.randomUUID(),name:'',initials:'',sport:'Strength & conditioning',dob:'',bodyweight:0,unit:'lb',roundingIncrement:5,program:'Not assigned',maxes:{},color:'mint'}:structuredClone(value));
  const movements=[...t.exercises.map(ex=>ex.name),...Object.keys(form.maxes)].filter((name,i,all)=>all.findIndex(v=>normalizeExercise(v)===normalizeExercise(name))===i);
  return <Modal title={value==='new'?'Add an athlete':'Edit athlete'} description="Profile, bodyweight, and personal strength records." onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();onSave({...form,name:form.name.trim(),initials:form.name.trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()});}}>
      <Field label="Full name"><input className="input" required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} /></Field>
      <div className="form-grid"><Field label="Birthday"><input className="input" type="date" required max={format(new Date(),'yyyy-MM-dd')} value={form.dob} onChange={e=>setForm({...form,dob:e.target.value})} /></Field><Field label="Current age"><input className="input" readOnly value={form.dob?`${age(form.dob)} years`:''} /></Field></div>
      <Field label="Training focus"><input className="input" value={form.sport} onChange={e=>setForm({...form,sport:e.target.value})} /></Field>
      <div className="form-grid"><Field label="Bodyweight"><input className="input" type="number" min="1" step="0.1" required value={form.bodyweight||''} onChange={e=>setForm({...form,bodyweight:Number(e.target.value)})} /></Field><Field label="Weight unit"><select className="input" value={form.unit} onChange={e=>setForm({...form,unit:e.target.value==='kg'?'kg':'lb'})}><option value="lb">Pounds (lb)</option><option value="kg">Kilograms (kg)</option></select></Field></div>
      <Field label="Weight Rounding Increment"><select className="input" value={form.roundingIncrement} onChange={e=>setForm({...form,roundingIncrement:e.target.value==='2.5'?2.5:5})}><option value="5">5 {form.unit} (default)</option><option value="2.5">2.5 {form.unit}</option></select></Field>
      <h3 className="font-bold text-sm mt-6">Exercise 1RMs <span className="font-normal text-muted-foreground text-xs">({form.unit})</span></h3>
      <div className="form-grid">{movements.map(name=><Field label={name} key={name}><input className="input" type="number" min="0.5" step="0.5" placeholder="Not recorded" value={exerciseMax(form.maxes,name)??''} onChange={e=>setForm({...form,maxes:setExerciseMax(form.maxes,name,e.target.value?Number(e.target.value):undefined)})} /></Field>)}</div>
      <div className="form-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!form.name.trim()}><Check />Save athlete</Button></div>
    </form>
  </Modal>;
}

function BlockFields({block,onChange,onRemove,index}:{block:Block;onChange:(b:Block)=>void;onRemove:()=>void;index:number}) {
  const t=useTraining();
  const subs=block.subExercises??[];
  const hasBlockInterval=block.roundInterval!==undefined&&block.roundInterval!==null&&block.roundInterval>0;
  const isCircuit=subs.length>0;
  const updateSub=(subIndex:number,nextSub:SubExercise)=>onChange({...block,subExercises:subs.map((s,idx)=>idx===subIndex?nextSub:s)});
  const removeSub=(subIndex:number)=>{
    const remaining=subs.filter((_,idx)=>idx!==subIndex);
    const next={...block};
    if(remaining.length)next.subExercises=remaining;
    else delete next.subExercises;
    onChange(next);
  };
  const addRound=()=>onChange({
    ...block,
    sets:[...block.sets,{reps:5,weight:null,weightSource:null,done:false,interval:hasBlockInterval?0:120,workSeconds:0}],
    ...(subs.length?{subExercises:subs.map(sub=>({...sub,sets:[...sub.sets,{reps:sub.sets[0]?.reps??10,weight:null,weightSource:null,done:false,interval:0,workSeconds:0}]}))}:{}),
  });
  const removeRound=(roundIndex:number)=>onChange({
    ...block,
    sets:block.sets.filter((_,j)=>j!==roundIndex),
    ...(subs.length?{subExercises:subs.map(sub=>({...sub,sets:sub.sets.filter((_,j)=>j!==roundIndex)}))}:{}),
  });
  return <div className="exercise-block">
    <div className="block-header"><span className="block-number">{String(index+1).padStart(2,'0')}</span><select className="input" aria-label={`Exercise ${index+1}`} value={block.exercise} onChange={e=>onChange({...block,exercise:e.target.value})}>{!t.exercises.some(ex=>ex.name===block.exercise)&&<option>{block.exercise}</option>}{t.exercises.map(ex=><option key={ex.name}>{ex.name}</option>)}</select><Button variant="ghost" size="icon" type="button" title="Remove block" onClick={onRemove}><Trash2 /></Button></div>
    <div className="form-grid"><Field label="Load mode"><select className="input" value={block.percent===null?'open':'percent'} onChange={e=>onChange({...block,percent:e.target.value==='percent'?75:null,sets:block.sets.map(s=>({...s,weight:null,weightSource:null}))})}><option value="open">Blank / open weight</option><option value="percent">% of 1RM</option></select></Field><Field label="Effort"><input className="input" value={block.effort} onChange={e=>onChange({...block,effort:e.target.value})} /></Field></div>
    <div className="form-grid">
      {block.percent!==null&&<Field label="% of 1RM"><input className="input" type="number" min="1" max="150" step="0.5" required value={block.percent||''} onChange={e=>onChange({...block,percent:Number(e.target.value)})} /></Field>}
      <Field label="Block round interval (sec)"><input className="input" type="number" min="0" step="5" placeholder="None (per-set)" value={block.roundInterval??''} onChange={e=>{const raw=e.target.value===''?null:Math.max(0,Number(e.target.value));onChange({...block,roundInterval:raw&&raw>0?raw:null});}} /></Field>
    </div>
    {hasBlockInterval&&<p className="text-[11px] text-muted-foreground mt-2">Block timer ({block.roundInterval}s) governs each full round{isCircuit?' across all circuit exercises (no separate sub-timers)':''}.</p>}
    <div className="sets-scroll"><div className="set-grid header mt-4"><span>{isCircuit||hasBlockInterval?'ROUND':'SET'}</span><span>REPS</span><span>WEIGHT</span><span>WORK (SEC)</span><span>REST (SEC)</span><span /></div>
      {block.sets.map((set,i)=><div className="set-grid" key={i}>
        <span className="text-muted-foreground">{i+1}</span>
        <input aria-label={`${block.exercise} set ${i+1} reps`} className="input" type="number" min="1" step="1" required value={set.reps||''} onChange={e=>onChange({...block,sets:block.sets.map((s,j)=>j===i?{...s,reps:Number(e.target.value)}:s)})} />
        <input aria-label={`${block.exercise} set ${i+1} weight`} className="input" type="number" min="0" step="0.5" placeholder={block.percent!==null?'Auto':'—'} disabled={block.percent!==null} value={set.weight??''} onChange={e=>{const nextWeight=e.target.value===''?null:Number(e.target.value);onChange({...block,sets:block.sets.map((s,j)=>j===i?{...s,weight:nextWeight,weightSource:nextWeight===null?null:'manual'}:s)});}} />
        <input aria-label={`${block.exercise} set ${i+1} work`} className="input" type="number" min="0" step="1" required value={set.workSeconds} onChange={e=>onChange({...block,sets:block.sets.map((s,j)=>j===i?{...s,workSeconds:Number(e.target.value)}:s)})} />
        <input aria-label={`${block.exercise} set ${i+1} rest`} className="input" type="number" min="0" step="1" disabled={hasBlockInterval||isCircuit} placeholder={hasBlockInterval?`${block.roundInterval}s`:'0'} value={hasBlockInterval?block.roundInterval??0:set.interval} onChange={e=>onChange({...block,sets:block.sets.map((s,j)=>j===i?{...s,interval:Math.max(0,Number(e.target.value))}:s)})} />
        <Button type="button" variant="ghost" size="icon" title={`Remove ${isCircuit||hasBlockInterval?'round':'set'} ${i+1}`} disabled={block.sets.length===1} onClick={()=>removeRound(i)}><X /></Button>
      </div>)}
    </div>
    {subs.map((sub,subIdx)=><div className="circuit-sub-block" key={sub.id}>
      <div className="block-header"><span className="text-[11px] font-semibold text-muted-foreground">Circuit +{subIdx+1}</span><select className="input" aria-label={`Circuit exercise ${subIdx+1}`} value={sub.exercise} onChange={e=>updateSub(subIdx,{...sub,exercise:e.target.value})}>{!t.exercises.some(ex=>ex.name===sub.exercise)&&<option>{sub.exercise}</option>}{t.exercises.map(ex=><option key={ex.name}>{ex.name}</option>)}</select><Button variant="ghost" size="icon" type="button" title="Remove circuit exercise" onClick={()=>removeSub(subIdx)}><Trash2 /></Button></div>
      <div className="form-grid"><Field label="Load mode"><select className="input" value={sub.percent===null?'open':'percent'} onChange={e=>updateSub(subIdx,{...sub,percent:e.target.value==='percent'?70:null,sets:sub.sets.map(s=>({...s,weight:null,weightSource:null}))})}><option value="open">Blank / open weight</option><option value="percent">% of 1RM</option></select></Field><Field label="Effort"><input className="input" value={sub.effort} onChange={e=>updateSub(subIdx,{...sub,effort:e.target.value})} /></Field></div>
      {sub.percent!==null&&<Field label="% of 1RM"><input className="input" type="number" min="1" max="150" step="0.5" required value={sub.percent||''} onChange={e=>updateSub(subIdx,{...sub,percent:Number(e.target.value)})} /></Field>}
      <div className="sets-scroll"><div className="set-grid header mt-3"><span>ROUND</span><span>REPS</span><span>WEIGHT</span><span>WORK (SEC)</span><span>TIMER</span><span /></div>
        {sub.sets.map((set,i)=><div className="set-grid" key={i}>
          <span className="text-muted-foreground">{i+1}</span>
          <input aria-label={`${sub.exercise} round ${i+1} reps`} className="input" type="number" min="1" step="1" required value={set.reps||''} onChange={e=>updateSub(subIdx,{...sub,sets:sub.sets.map((s,j)=>j===i?{...s,reps:Number(e.target.value)}:s)})} />
          <input aria-label={`${sub.exercise} round ${i+1} weight`} className="input" type="number" min="0" step="0.5" placeholder={sub.percent!==null?'Auto':'—'} disabled={sub.percent!==null} value={set.weight??''} onChange={e=>{const nextWeight=e.target.value===''?null:Number(e.target.value);updateSub(subIdx,{...sub,sets:sub.sets.map((s,j)=>j===i?{...s,weight:nextWeight,weightSource:nextWeight===null?null:'manual'}:s)});}} />
          <input aria-label={`${sub.exercise} round ${i+1} work`} className="input" type="number" min="0" step="1" value={set.workSeconds} onChange={e=>updateSub(subIdx,{...sub,sets:sub.sets.map((s,j)=>j===i?{...s,workSeconds:Number(e.target.value)}:s)})} />
          <span className="text-[10px] text-muted-foreground">{hasBlockInterval?`Block (${block.roundInterval}s)`:'Shared'}</span>
          <span />
        </div>)}
      </div>
    </div>)}
    <div className="flex gap-2 flex-wrap mt-2">
      <Button variant="ghost" type="button" size="sm" onClick={addRound}><Plus />{isCircuit||hasBlockInterval?'Add round':'Add set'}</Button>
      <Button variant="ghost" type="button" size="sm" onClick={()=>onChange({...block,subExercises:[...subs,newSubExercise('3-Pt Row',block.sets.length)]})}><Plus />Add circuit exercise</Button>
    </div>
  </div>;
}

type WorkoutDestination = { library: boolean; programId: string; day: number };
function WorkoutBuilder({value,onClose,onSave,inProgram=false}:{value:Workout|'new';onClose:()=>void;onSave:(w:Workout,destination?:WorkoutDestination)=>void;inProgram?:boolean}) {
  const t=useTraining();
  const [form,setForm]=useState<Workout>(()=>value==='new'?{id:crypto.randomUUID(),name:'',category:'Strength',blocks:[newBlock()]}:cloneWorkout(value));
  const [destination,setDestination]=useState('library');
  const [programId,setProgramId]=useState(t.programs[0]?.id??'');
  const [week,setWeek]=useState(0);const [day,setDay]=useState(0);
  const selectedProgram=t.programs.find(p=>p.id===programId);
  return <Modal wide title={value==='new'?'Build a workout':'Edit workout'} description={inProgram?'Program day session':'Workout library and program sessions'} onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();onSave({...form,name:form.name.trim()},inProgram?undefined:{library:destination!=='program',programId:destination==='library'?'':programId,day:week*7+day});}}>
      <div className="form-grid"><Field label="Workout name"><input className="input" required placeholder="e.g. Lower Body Strength" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} /></Field><Field label="Category"><select className="input" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{['Strength','Power','Conditioning','Recovery'].map(c=><option key={c}>{c}</option>)}</select></Field></div>
      {form.blocks.map((b,i)=><BlockFields key={b.id} block={b} index={i} onChange={block=>setForm({...form,blocks:form.blocks.map(v=>v.id===b.id?block:v)})} onRemove={()=>setForm({...form,blocks:form.blocks.filter(v=>v.id!==b.id)})} />)}
      <Button type="button" variant="outline" className="mt-5" onClick={()=>setForm({...form,blocks:[...form.blocks,newBlock()]})}><Plus />Add exercise</Button>
      {!inProgram&&<><Field label="Save to"><select className="input" value={destination} onChange={e=>setDestination(e.target.value)}><option value="library">Workout library</option><option value="program" disabled={!t.programs.length}>Program day only</option><option value="both" disabled={!t.programs.length}>Library and program day</option></select></Field>
      {destination!=='library'&&<><Field label="Program"><select className="input" value={programId} onChange={e=>{setProgramId(e.target.value);setWeek(0);}}>{t.programs.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><div className="form-grid"><Field label="Week"><select className="input" value={week} onChange={e=>setWeek(Number(e.target.value))}>{Array.from({length:selectedProgram?.weeks??0},(_,i)=><option key={i} value={i}>Week {i+1}</option>)}</select></Field><Field label="Day"><select className="input" value={day} onChange={e=>setDay(Number(e.target.value))}>{Array.from({length:7},(_,i)=><option key={i} value={i}>Day {i+1}</option>)}</select></Field></div></>}</>}
      <div className="form-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!form.blocks.length||!form.name.trim()||(!inProgram&&destination!=='library'&&!selectedProgram)}><Check />Save workout</Button></div>
    </form>
  </Modal>;
}
function ProgramEditor({value,initialTab='build',onClose,onSave}:{value:Program|'new';initialTab?:'build'|'zoom';onClose:()=>void;onSave:(p:Program)=>void}) {
  const t=useTraining();
  const [form,setForm]=useState<Program>(()=>value==='new'?{id:crypto.randomUUID(),name:'',weeks:DEFAULT_BLOCK_LENGTH,blockLength:DEFAULT_BLOCK_LENGTH,category:'Strength',days:[]}:structuredClone(value));
  const [tab,setTab]=useState<'build'|'zoom'>(initialTab);
  const [week,setWeek]=useState(0);const [day,setDay]=useState(0);const [workoutId,setWorkoutId]=useState(t.workouts[0]?.id??'');
  const [editingWorkout,setEditingWorkout]=useState<{value:Workout|'new';index:number|null}|null>(null);
  if(editingWorkout)return <WorkoutBuilder inProgram value={editingWorkout.value} onClose={()=>setEditingWorkout(null)} onSave={w=>{setForm(prev=>({...prev,days:editingWorkout.index===null?[...prev.days,{day:week*7+day,workout:cloneWorkout(w)}]:prev.days.map((d,i)=>i===editingWorkout.index?{...d,workout:cloneWorkout(w)}:d)}));setEditingWorkout(null);}} />;
  return <Modal wide title={value==='new'?'Build a program':'Edit program'} description="Plan every week, choose a 3–6 week mesocycle block length, and compare matching day slots." onClose={onClose}>
    <div className="view-toggle mb-4" role="tablist" aria-label="Program editor mode">
      <Button type="button" role="tab" aria-selected={tab==='build'} variant={tab==='build'?'default':'outline'} size="sm" onClick={()=>setTab('build')}>Build weeks</Button>
      <Button type="button" role="tab" aria-selected={tab==='zoom'} variant={tab==='zoom'?'default':'outline'} size="sm" onClick={()=>setTab('zoom')}>Mesocycle zoom ({form.blockLength}w)</Button>
    </div>
    <form onSubmit={e=>{e.preventDefault();onSave({...form,name:form.name.trim()});}}>
      <div className="form-grid">
        <Field label="Program name"><input className="input" required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Foundations of Strength" /></Field>
        <Field label="Block length"><select className="input" aria-label="Block length" value={form.blockLength} onChange={e=>{
          const nextLength=normalizeBlockLength(Number(e.target.value));
          const nextWeeks=form.weeks===form.blockLength?nextLength:Math.max(nextLength,form.weeks);
          setForm({...form,blockLength:nextLength,weeks:nextWeeks,days:form.days.filter(d=>d.day<nextWeeks*7)});
          setWeek(w=>Math.min(w,nextWeeks-1));
        }}>{BLOCK_LENGTH_OPTIONS.map(len=><option key={len} value={len}>{len} weeks{len===DEFAULT_BLOCK_LENGTH?' (default)':''}</option>)}</select></Field>
      </div>
      <div className="form-grid">
        <Field label="Total weeks"><input className="input" type="number" min="1" step="1" required value={form.weeks} onChange={e=>{const weeks=Math.max(1,Math.floor(Number(e.target.value)));setForm({...form,weeks,days:form.days.filter(d=>d.day<weeks*7)});setWeek(w=>Math.min(w,weeks-1));}} /></Field>
        <Field label="Focus"><select className="input" value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{['Strength','Performance','Powerlifting','General fitness'].map(c=><option key={c}>{c}</option>)}</select></Field>
      </div>
      {tab==='build'?<>
        <div className="week-days">{Array.from({length:form.weeks},(_,i)=><Button key={i} type="button" variant={week===i?'default':'outline'} size="sm" onClick={()=>setWeek(i)}>Week {i+1}</Button>)}</div>
        <div className="flex gap-2 flex-wrap"><select className="input w-auto" aria-label="Program day" value={day} onChange={e=>setDay(Number(e.target.value))}>{['Day 1','Day 2','Day 3','Day 4','Day 5','Day 6','Day 7'].map((d,i)=><option key={d} value={i}>{d}</option>)}</select><select className="input flex-1 min-w-40" aria-label="Workout to add" value={workoutId} onChange={e=>setWorkoutId(e.target.value)}>{t.workouts.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select><Button type="button" variant="outline" onClick={()=>{const w=t.workouts.find(v=>v.id===workoutId);if(w)setForm({...form,days:[...form.days,{day:week*7+day,workout:structuredClone(w)}]});}}><Plus />Add session</Button><Button type="button" variant="outline" onClick={()=>setEditingWorkout({value:'new',index:null})}><Plus />Build workout</Button></div>
        <div className="mt-4">{form.days.filter(d=>Math.floor(d.day/7)===week).sort((a,b)=>a.day-b.day).map((d,i)=><div className="flex items-center justify-between border-b border-border py-3" key={`${d.day}-${i}`}><div><span className="text-xs text-muted-foreground mr-3">Day {d.day%7+1}</span><strong className="text-xs">{d.workout.name}</strong></div><div className="flex gap-1"><Button type="button" variant="ghost" size="icon" title={`Edit session: ${d.workout.name}`} aria-label={`Edit session: ${d.workout.name}`} onClick={()=>setEditingWorkout({value:d.workout,index:form.days.indexOf(d)})}><Pencil /></Button><Button type="button" variant="ghost" size="icon" title="Remove session" onClick={()=>setForm({...form,days:form.days.filter(v=>v!==d)})}><Trash2 /></Button></div></div>)}</div>
        <Button type="button" variant="ghost" size="sm" className="mt-4" disabled={form.weeks<2} onClick={()=>{const weekDays=form.days.filter(d=>Math.floor(d.day/7)===week);setForm({...form,days:Array.from({length:form.weeks},(_,i)=>weekDays.map(d=>({day:i*7+d.day%7,workout:structuredClone(d.workout)}))).flat()});}}>Repeat this week across program<ArrowRight /></Button>
      </>:<div className="mt-5"><ProgramMesocycleZoom program={form} onEditWorkout={(w,idx)=>setEditingWorkout({value:w,index:idx})} /></div>}
      <div className="form-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!form.days.length||!form.name.trim()}><Check />Save program</Button></div>
    </form>
  </Modal>;
}
function AssignDialog({value,onClose,onSave}:{value:Program;onClose:()=>void;onSave:(p:Program,a:Athlete,date:string)=>void}) {
  const t=useTraining();const [programId,setProgramId]=useState(value.id);const [athleteId,setAthleteId]=useState(t.athletes[0]?.id??'');const [date,setDate]=useState(format(new Date(),'yyyy-MM-dd'));
  const program=t.programs.find(p=>p.id===programId);
  return <Modal title="Assign a program" description="Start a fresh training plan on an athlete’s calendar." onClose={onClose}><form onSubmit={e=>{e.preventDefault();const a=t.athletes.find(v=>v.id===athleteId);if(a&&program)onSave(program,a,date);}}><Field label="Program"><select className="input" value={programId} onChange={e=>setProgramId(e.target.value)}>{t.programs.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Athlete"><select className="input" value={athleteId} onChange={e=>setAthleteId(e.target.value)}>{t.athletes.map(a=><option key={a.id} value={a.id}>{a.name}{a.sport==='Self-coached'?' (my training)':''}</option>)}</select></Field><Field label="Start date"><input className="input" type="date" required value={date} onChange={e=>setDate(e.target.value)} /></Field><p className="text-xs text-muted-foreground mt-5">{program?.weeks} weeks · {program?.days.length} sessions</p><div className="form-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit"><CalendarDays />Assign program</Button></div></form></Modal>;
}
function ExerciseEditor({value,onClose,onSave}:{value:Exercise|'new';onClose:()=>void;onSave:(e:Exercise)=>void}) {
  const t=useTraining();const [form,setForm]=useState<Exercise>(()=>value==='new'?{name:'',eTier:'E1',mTier:'M1',unilateral:false,effort:'RPE',deSubType:'Strength',plyo:0}:{...value});const [error,setError]=useState('');
  return <Modal title={value==='new'?'Add exercise':'Edit exercise'} description="Manage the canonical movement and training defaults." onClose={onClose}><form onSubmit={e=>{e.preventDefault();if(t.exercises.some(ex=>ex.name.toLowerCase()===form.name.trim().toLowerCase()&&(value==='new'||ex.name!==value.name))){setError('This movement already exists.');return;}onSave({...form,name:form.name.trim()});}}><Field label="Movement name"><input className="input" required value={form.name} onChange={e=>setForm({...form,name:e.target.value})} /></Field><div className="form-grid"><Field label="E tier"><select className="input" value={form.eTier} onChange={e=>setForm({...form,eTier:e.target.value})}>{['E1','E2','E3'].map(v=><option key={v}>{v}</option>)}</select></Field><Field label="M tier"><select className="input" value={form.mTier} onChange={e=>setForm({...form,mTier:e.target.value})}>{['M1','M2','M3'].map(v=><option key={v}>{v}</option>)}</select></Field><Field label="Default effort mode"><select className="input" value={form.effort} onChange={e=>setForm({...form,effort:e.target.value})}>{['RPE','RIR','% 1RM','Contacts','Time'].map(v=><option key={v}>{v}</option>)}</select></Field><Field label="DE subtype"><input className="input" value={form.deSubType} onChange={e=>setForm({...form,deSubType:e.target.value})} /></Field><Field label="Plyometric rating"><input className="input" type="number" min="0" max="5" value={form.plyo} onChange={e=>setForm({...form,plyo:Number(e.target.value)})} /></Field><Field label="Laterality"><select className="input" value={form.unilateral?'yes':'no'} onChange={e=>setForm({...form,unilateral:e.target.value==='yes'})}><option value="no">Bilateral</option><option value="yes">Unilateral</option></select></Field></div>{error&&<p className="text-destructive text-xs mt-3">{error}</p>}<div className="form-actions"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit"><Check />Save exercise</Button></div></form></Modal>;
}
function SessionDialog({value,onClose,onSave,onUpdate,onOpen,viewerRole}:{viewerRole:'coach'|'athlete';value:Scheduled;onClose:()=>void;onSave:(w:Scheduled)=>void;onUpdate:(w:Scheduled)=>void;onOpen:(w:Scheduled)=>void}) {
  const t=useTraining();
  const [form,setForm]=useState(()=>structuredClone(value));
  const [zoom,setZoom]=useState<'workout'|'microcycle'|'mesocycle'>('workout');
  const [stage,setStage]=useState<'overview'|'active'>(()=>(value.completed||Boolean(t.timers[value.id])?'active':'overview'));
  const steps=sessionSteps(form);
  const activeStepIndex=t.timers[form.id]?.cursor??firstIncompleteStepIndex(form);
  const activeStep=steps[activeStepIndex];
  const sets=form.blocks.flatMap(blockAllSets);
  const completed=sets.filter(s=>s.done).length;
  const athlete=t.athletes.find(a=>a.id===value.athleteId);
  const handleCompleteSteps=(records:StepRestRecord[])=>{
    if(!records.length)return;
    setForm(prev=>records.reduce((acc,rec)=>applyCompletedStepToWorkout(acc,rec,athlete),prev));
  };
  const handleStartWorkout=()=>{
    const initialCursor=firstIncompleteStepIndex(form);
    t.setTimers(prev=>(prev[form.id]?prev:{...prev,[form.id]:startTimer(Date.now(),initialCursor)}));
    setZoom('workout');
    setStage('active');
  };
  const timedForm = () => {
    const timer=t.timers[form.id];
    return timer?{...form,sessionSeconds:Math.floor(timerElapsed(timer,Date.now()).total)}:form;
  };
  const save = (finish: boolean) => {
    const next={...timedForm(),completed:finish || (completed===sets.length&&sets.length>0)};
    if(next.completed)t.setTimers(prev=>{const timer=prev[form.id];return timer?{...prev,[form.id]:{...timer,endedAt:timer.endedAt??Date.now()}}:prev;});
    onSave(next);
  };
  const close = () => { if(stage==='active')onUpdate(timedForm()); onClose(); };
  const related=t.scheduled.map(s=>s.id===form.id?form:s);
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogContent className={`workout-player-dialog ${zoom!=='workout'?'workout-player-wide':''}`}>
    <div className="workout-player-scroll">
    {stage==='overview'?<PreWorkoutOverview workout={form} athlete={athlete} sessions={related} onStart={handleStartWorkout} onClose={close} />:<>
    <SessionTimer workout={form} steps={steps} activeStep={activeStep} onCompleteSteps={handleCompleteSteps} />
    <div className="player-topbar">
      <div className="player-topbar-meta">
        <DialogTitle className="player-topbar-title truncate">{form.name}</DialogTitle>
        <DialogDescription className="player-topbar-sub truncate">{athlete?.name??''} · {format(parseISO(form.date),'EEE, MMM d')}</DialogDescription>
      </div>
      <div className="player-zoom-tabs" role="group" aria-label="Workout zoom level">
        {(['workout','microcycle','mesocycle'] as const).map(view=><Button key={view} type="button" variant="ghost" aria-label={view==='workout'?'Workout':view==='microcycle'?'Microcycle':'Mesocycle'} aria-pressed={zoom===view} className={`player-zoom-tab ${zoom===view?'active':''}`} onClick={()=>setZoom(view)}>{view==='workout'?'Workout':view==='microcycle'?'Week':'Block'}</Button>)}
      </div>
      <Button variant="ghost" size="icon" className="player-close" aria-label="Close workout" onClick={close}><X /></Button>
    </div>
    {zoom==='workout'?<>
      <SessionBlocks workout={form} athlete={athlete} steps={steps} activeStepIndex={activeStepIndex} onChangeWorkout={setForm} />
      <div className="player-footer">
      <div className="flex items-center justify-between text-xs"><span>{completed} of {sets.length} sets completed</span><span className="text-muted-foreground">{form.category}</span></div>
      <div className="session-progress">{sets.map((s,i)=><i key={i} className={s.done?'':'opacity-0'} />)}</div>
      {athlete&&<WorkoutStress workout={form} athlete={athlete} />}
      </div>
    </>:<div className="player-zoom-body">
      <WorkoutZoom key={`${form.id}-${zoom}`} focus={form} sessions={related} mode={zoom} onOpen={w=>{onUpdate(timedForm());if(w.id===form.id)setZoom('workout');else onOpen(w);}} />
      {athlete&&<WorkloadPanel athlete={athlete} sessions={related} anchor={form.date} viewerRole={viewerRole} />}
    </div>}
    <div className="player-footer form-actions"><Button variant="outline" onClick={()=>save(false)}>Save progress</Button><Button disabled={completed!==sets.length||sets.length===0} onClick={()=>save(true)}><CheckCheck />Finish workout</Button></div>
    </>}
    </div>
    </DialogContent>
  </Dialog>;
}
