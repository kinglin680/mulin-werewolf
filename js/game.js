// 狼人杀游戏核心逻辑
const Game = {
  // 角色定义
  roles: {
    werewolf:  { name:'狼人',   emoji:'🐺', team:'werewolf', night:true,  desc:'每晚可杀一人' },
    villager:  { name:'村民',   emoji:'👨‍🌾', team:'villager',  night:false, desc:'无特殊能力' },
    seer:      { name:'预言家', emoji:'🔮', team:'villager',  night:true,  desc:'每晚查验一人身份' },
    witch:     { name:'女巫',   emoji:'🧙‍♀️', team:'villager',  night:true,  desc:'有一瓶解药和一瓶毒药' },
    hunter:    { name:'猎人',   emoji:'🏹', team:'villager',  night:false, desc:'被淘汰时可开枪带人' },
    guard:     { name:'守卫',   emoji:'🛡️', team:'villager',  night:true,  desc:'每晚可守护一人' },
    idiot:     { name:'白痴',   emoji:'🤪', team:'villager',  night:false, desc:'被投票放逐时亮身份免死' },
  },

  // 预设配置
  presets: {
    6:  { werewolf:2, villager:2, seer:1, witch:1 },
    7:  { werewolf:2, villager:3, seer:1, witch:1 },
    8:  { werewolf:3, villager:2, seer:1, witch:1, hunter:1 },
    9:  { werewolf:3, villager:3, seer:1, witch:1, hunter:1 },
    10: { werewolf:3, villager:4, seer:1, witch:1, hunter:1 },
    11: { werewolf:4, villager:4, seer:1, witch:1, hunter:1 },
    12: { werewolf:4, villager:4, seer:1, witch:1, hunter:1, guard:1 },
    13: { werewolf:4, villager:4, seer:1, witch:1, hunter:1, guard:1, idiot:1 },
    14: { werewolf:5, villager:5, seer:1, witch:1, hunter:1, guard:1 },
    15: { werewolf:5, villager:5, seer:1, witch:1, hunter:1, guard:1, idiot:1 },
  },

  // 游戏状态
  state: null,

  init(playerNames) {
    this.state = {
      players: playerNames.map((name, i) => ({
        id: i, name, role: null, alive: true,
        isSheriff: false, sheriffVotes: 0,
        protected: false,   // 被守卫守护
        poisoned: false,    // 被女巫毒杀
      })),
      round: 0,
      phase: 'setup',  // setup|roleReveal|night|day|gameOver
      nightStep: 0,    // 0=guard, 1=werewolf, 2=witch, 3=seer
      nightActions: {
        guardProtect: null,   // 守卫守护的人
        werewolfKill: null,   // 狼人刀的人
        witchSave: null,      // 女巫救的人
        witchPoison: null,    // 女巫毒的人
        seerCheck: null,      // 预言家查验的人
      },
      witchAntidoteUsed: false,
      witchPoisonUsed: false,
      lastGuardProtect: null, // 上一轮守卫守护的人（不能连续守同一人）
      dayStep: 0,   // 0=sheriffElection, 1=deathAnnounce, 2=speech, 3=vote
      sheriffCandidates: [],
      speechOrder: [],
      speechIndex: 0,
      voteResults: {},
      winner: null,
      log: [],
      history: [],
    };
    return this.state;
  },

  assignRoles(roleConfig) {
    // roleConfig = { werewolf: 3, seer: 1, ... }
    const s = this.state;
    const roleList = [];
    for (const [role, count] of Object.entries(roleConfig)) {
      for (let i = 0; i < count; i++) roleList.push(role);
    }
    // Fisher-Yates shuffle
    for (let i = roleList.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [roleList[i], roleList[j]] = [roleList[j], roleList[i]];
    }
    s.players.forEach((p, i) => { p.role = roleList[i]; });
    s.phase = 'roleReveal';
    return s;
  },

  getAlivePlayers() {
    return this.state.players.filter(p => p.alive);
  },

  getDeadPlayers() {
    return this.state.players.filter(p => !p.alive);
  },

  getWerewolves() {
    return this.state.players.filter(p => p.alive && p.role === 'werewolf');
  },

  getPlayersByTeam(team) {
    const roleIds = Object.entries(this.roles)
      .filter(([, r]) => r.team === team)
      .map(([id]) => id);
    return this.state.players.filter(p => roleIds.includes(p.role));
  },

  // 夜晚阶段
  startNight() {
    const s = this.state;
    s.round++;
    s.phase = 'night';
    s.nightStep = this._getNightStepOrder()[0];
    s.nightActions = {
      guardProtect: null,
      werewolfKill: null,
      witchSave: null,
      witchPoison: null,
      seerCheck: null,
    };
    // 清除保护标记
    s.players.forEach(p => { p.protected = false; p.poisoned = false; });
    s.log.push(`--- 第 ${s.round} 夜 ---`);
  },

  _getNightStepOrder() {
    const steps = [];
    const hasGuard = this.state.players.some(p => p.role === 'guard' && p.alive);
    const hasWerewolf = this.state.players.some(p => p.role === 'werewolf' && p.alive);
    const hasWitch = this.state.players.some(p => p.role === 'witch' && p.alive);
    const hasSeer = this.state.players.some(p => p.role === 'seer' && p.alive);
    if (hasGuard) steps.push('guard');
    if (hasWerewolf) steps.push('werewolf');
    if (hasWitch) steps.push('witch');
    if (hasSeer) steps.push('seer');
    return steps;
  },

  getNightSteps() {
    const order = this._getNightStepOrder();
    return order.map(step => ({
      id: step,
      name: this.roles[step].name,
      emoji: this.roles[step].emoji,
      desc: this._getNightStepDesc(step),
    }));
  },

  _getNightStepDesc(step) {
    switch (step) {
      case 'guard': return '请选择今晚要守护的玩家';
      case 'werewolf': return '请选择今晚要击杀的玩家';
      case 'witch': return '是否使用解药或毒药';
      case 'seer': return '请选择今晚要查验的玩家';
      default: return '';
    }
  },

  setNightAction(step, playerId) {
    const s = this.state;
    switch (step) {
      case 'guard':
        s.nightActions.guardProtect = playerId;
        if (playerId !== null) {
          const p = this.state.players.find(x => x.id === playerId);
          if (p) p.protected = true;
        }
        break;
      case 'werewolf':
        s.nightActions.werewolfKill = playerId;
        break;
      case 'seer':
        s.nightActions.seerCheck = playerId;
        break;
    }
  },

  witchSave(playerId) {
    this.state.nightActions.witchSave = playerId;
    this.state.witchAntidoteUsed = true;
    this.state.log.push('女巫使用了解药');
  },

  witchPoison(playerId) {
    this.state.nightActions.witchPoison = playerId;
    this.state.witchPoisonUsed = true;
    const p = this.state.players.find(x => x.id === playerId);
    if (p) p.poisoned = true;
    this.state.log.push('女巫使用了毒药');
  },

  witchSkip() {
    this.state.nightActions.witchSave = 'skip';
    this.state.nightActions.witchPoison = 'skip';
  },

  // 结算夜晚
  resolveNight() {
    const s = this.state;
    const na = s.nightActions;
    const deaths = [];

    // 狼人刀人
    if (na.werewolfKill !== null) {
      const target = s.players.find(p => p.id === na.werewolfKill);
      if (target) {
        // 检查是否被守卫守护
        if (na.guardProtect === target.id) {
          s.log.push(`守卫守护了 ${target.name}，免于被杀`);
          // 但如果也被毒了，还是要死
          if (na.witchPoison !== target.id) {
            target.protected = true;
          }
        }
        // 检查女巫是否救了
        if (na.witchSave === target.id) {
          s.log.push(`女巫救了 ${target.name}`);
        } else if (na.guardProtect !== target.id) {
          // 没被守也没被救 → 死亡
          if (!target.poisoned || na.witchPoison === target.id) {
            deaths.push(target);
          }
        }
      }
    }

    // 女巫毒人
    if (na.witchPoison !== null && na.witchPoison !== 'skip') {
      const target = s.players.find(p => p.id === na.witchPoison);
      if (target && target.alive && !deaths.includes(target)) {
        deaths.push(target);
      }
    }

    // 标记死亡
    deaths.forEach(p => {
      p.alive = false;
      s.log.push(`${p.name} 死亡`);
    });
    s.lastNightDeaths = [...deaths];

    // 更新上一轮守护
    s.lastGuardProtect = na.guardProtect;

    return deaths;
  },

  // 白天阶段
  startDay(deaths) {
    const s = this.state;
    s.phase = 'day';
    s.dayStep = 0; // sheriff election
    s.sheriffCandidates = [];
    s.speechOrder = this._generateSpeechOrder();
    s.speechIndex = 0;
    s.voteResults = {};
    s.log.push(`--- 第 ${s.round} 天 ---`);
    if (deaths.length > 0) {
      s.log.push(`死亡: ${deaths.map(p => p.name).join('、')}`);
    } else {
      s.log.push('昨晚是平安夜');
    }
  },

  _generateSpeechOrder() {
    const alive = this.getAlivePlayers();
    const sheriff = alive.find(p => p.isSheriff);
    if (sheriff) {
      // 警长决定发言顺序
      return [...alive]; // 默认顺时针，可切换逆时针
    }
    return [...alive];
  },

  addSheriffCandidate(playerId) {
    if (!this.state.sheriffCandidates.includes(playerId)) {
      this.state.sheriffCandidates.push(playerId);
    }
  },

  removeSheriffCandidate(playerId) {
    this.state.sheriffCandidates = this.state.sheriffCandidates.filter(id => id !== playerId);
  },

  electSheriff(winnerId) {
    const p = this.state.players.find(x => x.id === winnerId);
    if (p) p.isSheriff = true;
    this.state.log.push(`${p ? p.name : '无人'} 当选警长`);
  },

  castVote(voterId, targetId) {
    this.state.voteResults[voterId] = targetId;
  },

  tallyVotes() {
    const tally = {};
    const alive = this.getAlivePlayers();
    for (const [voterId, targetId] of Object.entries(this.state.voteResults)) {
      if (targetId !== null && targetId !== 'abstain') {
        tally[targetId] = (tally[targetId] || 0) + 1;
      }
    }
    // Sort by votes
    const sorted = Object.entries(tally)
      .map(([id, count]) => ({ id: parseInt(id), count }))
      .sort((a, b) => b.count - a.count);
    return sorted;
  },

  eliminatePlayer(playerId) {
    const p = this.state.players.find(x => x.id === playerId);
    if (!p) return;
    // 白痴特殊处理
    if (p.role === 'idiot' && p.alive) {
      p.alive = false;
      p.idiotRevealed = true;
      this.state.log.push(`${p.name}（白痴）被放逐但亮明身份，仍可发言不可投票`);
      // 白痴被投票出局后亮身份，不真正死亡，但不能再投票
      return;
    }
    p.alive = false;
    this.state.log.push(`${p.name} 被放逐`);
  },

  hunterShoot(playerId) {
    const p = this.state.players.find(x => x.id === playerId);
    if (p && p.alive) {
      p.alive = false;
      this.state.log.push(`猎人开枪带走了 ${p.name}`);
    }
  },

  // 胜负判定
  checkWinCondition() {
    const aliveWerewolves = this.state.players.filter(
      p => p.alive && p.role === 'werewolf'
    ).length;
    const aliveVillagers = this.state.players.filter(
      p => p.alive && ['villager', 'seer', 'witch', 'hunter', 'guard', 'idiot'].includes(p.role)
    ).length;

    if (aliveWerewolves === 0) {
      this.state.winner = 'villager';
      this.state.phase = 'gameOver';
      return 'villager';
    }
    if (aliveWerewolves >= aliveVillagers) {
      this.state.winner = 'werewolf';
      this.state.phase = 'gameOver';
      return 'werewolf';
    }
    return null;
  },

  // 工具函数
  getRoleConfig(playerCount) {
    return this.presets[playerCount] || null;
  },

  getSeerResult(playerId) {
    const p = this.state.players.find(x => x.id === playerId);
    if (!p) return null;
    return p.role === 'werewolf' ? '狼人' : '好人';
  },
};

// Debug helper
if (typeof window !== 'undefined') window.Game = Game;
