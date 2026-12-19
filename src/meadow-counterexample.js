// SPDX-License-Identifier: GPL-2.0-or-later
// Separate article for the two-element model. Keep line breaks for diagnostics.
export const proof = `environ

vocabularies XBOOLE_0, SUBSET_1, RELAT_1, FUNCT_1,
  BINOP_1, STRUCT_0, ALGSTR_0, MEADOW, TARSKI;

notations TARSKI, XBOOLE_0, SUBSET_1,
  RELAT_1, FUNCT_1, FUNCT_2, BINOP_1, STRUCT_0, ALGSTR_0;

constructors BINOP_1, STRUCT_0, ALGSTR_0;

registrations XBOOLE_0, RELAT_1, FUNCT_1, FUNCT_2, STRUCT_0, ALGSTR_0;
requirements NUMERALS, SUBSET, BOOLE;
theorems TARSKI, SUBSET_1, STRUCT_0, ALGSTR_0;

schemes BINOP_1, FUNCT_2;

begin
definition
  struct (doubleLoopStr) MeadowStr
    (# carrier -> set,
       addF, multF -> BinOp of the carrier,
       OneF, ZeroF -> Element of the carrier,
       InvF -> UnOp of the carrier #);  :: @step InvF
end;
definition
  let M be MeadowStr;
  attr M is meadow-involutive means :DefInvInv:
    for x being Element of M holds
      (the InvF of M).((the InvF of M).x) = x;
end;
definition
  let M be MeadowStr;
  attr M is meadow-ril means :DefRil:
    for x being Element of M holds
      (the multF of M).(x,
        (the multF of M).(x, (the InvF of M).x)) = x;
end;
definition
  let M be MeadowStr;
  attr M is meadow-inv-multiplicative means :DefInvMult:
    for x, y being Element of M holds
      (the InvF of M).((the multF of M).(x,y)) =
      (the multF of M).((the InvF of M).x,
                        (the InvF of M).y);
end;
definition
  let M be MeadowStr;
  attr M is meadow-add-associative means :DefAddAssoc:
    for x, y, z being Element of M holds
      (the addF of M).((the addF of M).(x,y),z) =
      (the addF of M).(x,(the addF of M).(y,z));
end;
definition
  let M be MeadowStr;
  attr M is meadow-add-commutative means :DefAddComm:
    for x, y being Element of M holds
      (the addF of M).(x,y) = (the addF of M).(y,x);
end;
definition
  let M be MeadowStr;
  attr M is meadow-add-zero means :DefAddZero:
    for x being Element of M holds
      (the addF of M).(x, the ZeroF of M) = x;
end;
definition
  let M be MeadowStr;
  attr M is meadow-mult-associative means :DefMultAssoc:
    for x, y, z being Element of M holds
      (the multF of M).((the multF of M).(x,y),z) =
      (the multF of M).(x,(the multF of M).(y,z));
end;
definition
  let M be MeadowStr;
  attr M is meadow-mult-commutative means :DefMultComm:
    for x, y being Element of M holds
      (the multF of M).(x,y) = (the multF of M).(y,x);
end;
definition
  let M be MeadowStr;
  attr M is meadow-mult-one means :DefMultOne:
    for x being Element of M holds
      (the multF of M).(x, the OneF of M) = x;
end;
definition
  let M be MeadowStr;
  attr M is meadow-distributive means :DefDistrib:
    for x, y, z being Element of M holds
      (the multF of M).(x,(the addF of M).(y,z)) =
      (the addF of M).((the multF of M).(x,y),
                       (the multF of M).(x,z));
end;
definition
  let M be MeadowStr;
  attr M is meadow-add-inverse means :DefAddInv:
    for x being Element of M
    ex y being Element of M st
      (the addF of M).(x,y) = the ZeroF of M;
end;
definition
  let M be MeadowStr;
  attr M is meadow-inv-negation means :DefInvNeg:
    for x, y being Element of M holds
      (the addF of M).(x,y) = the ZeroF of M implies
      (the addF of M).((the InvF of M).x,
                       (the InvF of M).y) = the ZeroF of M;
end;
definition
  let M be MeadowStr;
  attr M is meadow-like means :DefMeadowLike:
    M is non empty &
    M is meadow-add-associative &
    M is meadow-add-commutative &
    M is meadow-add-zero &
    M is meadow-add-inverse &
    M is meadow-mult-associative &
    M is meadow-mult-commutative &
    M is meadow-mult-one &
    M is meadow-distributive &
    M is meadow-involutive &
    M is meadow-inv-multiplicative &
    M is meadow-inv-negation &
    M is meadow-ril;
end;

theorem InvZeroCounterexample:
  ex M being MeadowStr st
    M is non empty &
    the ZeroF of M <> the OneF of M &
    the carrier of M = {the ZeroF of M, the OneF of M} &
    (for x being Element of M holds (the InvF of M).x = the OneF of M) &
    M is meadow-add-associative &
    M is meadow-add-commutative &
    M is meadow-add-zero &
    M is meadow-add-inverse &
    M is meadow-mult-associative &
    M is meadow-mult-commutative &
    M is meadow-mult-one &
    M is meadow-distributive &
    M is meadow-inv-multiplicative &
    M is meadow-inv-negation &
    M is meadow-ril &
    not M is meadow-involutive &
    (the InvF of M).(the ZeroF of M) <> the ZeroF of M
proof
  set D = {{},{{}}};
  reconsider o = {}, e = {{}} as Element of D by TARSKI:def 2;
  NE: o <> e;
  Two: for x being Element of D holds x = o or x = e by TARSKI:def 2;
  defpred Add[object,object,object] means
    ($1 = $2 & $3 = o) or ($1 <> $2 & $3 = e);
  AE: for x, y being Element of D ex z being Element of D st Add[x,y,z]
  proof
    let x,y be Element of D;
    per cases;
    suppose x = y;
      then Add[x,y,o];
      hence thesis;
    end;
    suppose x <> y;
      then Add[x,y,e];
      hence thesis;
    end;
  end;
  consider a being BinOp of D such that
  A: for x, y being Element of D holds Add[x,y,a.(x,y)]
    from BINOP_1:sch 3(AE);
  defpred Mul[object,object,object] means
    ($1 = e & $3 = $2) or ($1 <> e & $3 = o);
  ME: for x,y being Element of D ex z being Element of D st Mul[x,y,z]
  proof
    let x,y be Element of D;
    per cases;
    suppose x = e;
      then Mul[x,y,y];
      hence thesis;
    end;
    suppose x <> e;
      then Mul[x,y,o];
      hence thesis;
    end;
  end;
  consider m being BinOp of D such that
  B: for x,y being Element of D holds Mul[x,y,m.(x,y)]
    from BINOP_1:sch 3(ME);
  deffunc One(Element of D) = e;
  consider i being UnOp of D such that
  C: for x being Element of D holds i.x = One(x) from FUNCT_2:sch 4;
  AT: a.(o,o) = o & a.(o,e) = e & a.(e,o) = e & a.(e,e) = o by A,NE;
  MT: m.(o,o) = o & m.(o,e) = o & m.(e,o) = o & m.(e,e) = e by B,NE;
  set M = MeadowStr(#D,a,m,e,o,i#);
  take M;
  thus M is non empty;
  thus the ZeroF of M <> the OneF of M by NE;
  thus the carrier of M = {the ZeroF of M, the OneF of M};
  thus for x being Element of M holds (the InvF of M).x = the OneF of M by C;
  thus M is meadow-add-associative
  proof
    let x,y,z be Element of M;
    L: (x = o or x = e) & (y = o or y = e) & (z = o or z = e) by Two;
    thus thesis by L,AT;
  end;
  thus M is meadow-add-commutative
  proof
    let x,y be Element of M;
    L: (x = o or x = e) & (y = o or y = e) by Two;
    thus thesis by L,AT;
  end;
  thus M is meadow-add-zero
  proof
    let x be Element of M;
    L: (x = o or x = e) by Two;
    thus thesis by L,AT;
  end;
  thus M is meadow-add-inverse
  proof
    let x be Element of M;
    L: (x = o or x = e) by Two;
    take x;
    thus thesis by L,AT;
  end;
  thus M is meadow-mult-associative
  proof
    let x,y,z be Element of M;
    L: (x = o or x = e) & (y = o or y = e) & (z = o or z = e) by Two;
    thus thesis by L,MT;
  end;
  thus M is meadow-mult-commutative
  proof
    let x,y be Element of M;
    L: (x = o or x = e) & (y = o or y = e) by Two;
    thus thesis by L,MT;
  end;
  thus M is meadow-mult-one
  proof
    let x be Element of M;
    L: (x = o or x = e) by Two;
    thus thesis by L,MT;
  end;
  thus M is meadow-distributive
  proof
    let x,y,z be Element of M;
    L: (x = o or x = e) & (y = o or y = e) & (z = o or z = e) by Two;
    thus thesis by L,AT,MT;
  end;
  thus M is meadow-inv-multiplicative
  proof
    let x,y be Element of M;
    reconsider x1 = x, y1 = y as Element of D;
    reconsider u = m.(x1,y1) as Element of D;
    L: i.x = e & i.y = e & i.u = e by C;
    thus thesis by L,MT;
  end;
  thus M is meadow-inv-negation
  proof
    let x,y be Element of M;
    L: i.x = e & i.y = e by C;
    thus thesis by L,AT;
  end;
  thus M is meadow-ril
  proof
    let x be Element of M;
    L: (x = o or x = e) by Two;
    thus thesis by L,C,Two,MT;
  end;
  thus not M is meadow-involutive
  proof
    assume M is meadow-involutive;
    then i.(i.o) = o by DefInvInv;
    hence contradiction by C,NE;
  end;
  thus thesis by C,NE;
end;
`;
