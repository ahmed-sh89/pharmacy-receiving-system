// Deterministic clock for Duty fixtures whose assertions use the November 2026
// synthetic month. The clock starts at 15 November 2026 09:00 Riyadh time and
// keeps advancing at the real rate, so timing logic (Date.now) still progresses.
const RealDate=Date;
const START=new RealDate('2026-11-15T09:00:00+03:00').getTime();
const offset=START-RealDate.now();
class DutyFixedDate extends RealDate{
 constructor(...args){if(args.length)super(...args);else super(RealDate.now()+offset);}
 static now(){return RealDate.now()+offset;}
}
module.exports={DutyFixedDate};
