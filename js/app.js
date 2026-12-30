// 狼人杀上帝小程序 - UI 控制器
const App = {
  playerNames: [],
  roleConfig: {},
  revealIndex: 0,
  revealStage: 'cover', // cover | revealed
  nightStepIndex: 0,
  selectedTarget: null,

  init() {
    this.renderSetup();
  },

  // ========== 渲染函数 ==========
  html(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') el.className = v;
      else if (k === 'innerHTML') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style') Object.assign(el.style, v);
      else el.setAttribute(k, v);
    }
    for (const child of children) {
      if (typeof child === 'string') el.appendChild(document.createTextNode(child));
      else if (child) el.appendChild(child);
    }
    return el;
  },

  render(children) {
    const app = document.getElementById('app');
    app.innerHTML = '';
    if (Array.isArray(children)) {
      children.forEach(c => app.appendChild(c));
    } else {
      app.appendChild(children);
    }
  },

  // ========== 页面：初始设置 ==========
  renderSetup() {
    const defaultCount = 9;
    this.playerNames = Array.from({ length: defaultCount }, (_, i) => `玩家${i + 1}`);

    const numCtrl = this.html('div', { className: 'num-ctrl' });

    const updatePlayerList = () => {
      const count = this.playerNames.length;
      nameList.innerHTML = '';
      this.playerNames.forEach((name, i) => {
        const row = this.html('div', { className: 'name-row fade-in' },
          this.html('span', { className: 'num' }, `${i + 1}.`),
          this.html('input', {
            className: 'input',
            value: name,
            placeholder: `玩家${i + 1}`,
            onInput: (e) => { this.playerNames[i] = e.target.value || `玩家${i + 1}`; },
          }),
        );
        nameList.appendChild(row);
      });
      countVal.textContent = count;
      // Update preset info
      this.renderRoleConfigPreview();
    };

    // Number controls
    const countVal = this.html('span', { className: 'num-val' }, String(defaultCount));
    const btnMinus = this.html('button', { className: 'btn btn-outline', disabled: true, onClick: () => {
      if (this.playerNames.length > 6) {
        this.playerNames.pop();
        updatePlayerList();
      }
      btnMinus.disabled = this.playerNames.length <= 6;
      btnPlus.disabled = this.playerNames.length >= 15;
    }}, '-');
    const btnPlus = this.html('button', { className: 'btn btn-outline', onClick: () => {
      if (this.playerNames.length < 15) {
        this.playerNames.push(`玩家${this.playerNames.length + 1}`);
        updatePlayerList();
      }
      btnMinus.disabled = this.playerNames.length <= 6;
      btnPlus.disabled = this.playerNames.length >= 15;
    }}, '+');
    numCtrl.append(btnMinus, countVal, btnPlus);

    const nameList = this.html('div', { className: 'name-editor' });
    updatePlayerList();

    // Role config preview
    const rolePreview = this.html('div', { id: 'rolePreview' });
    this.renderRoleConfigPreview = () => {
      const config = Game.getRoleConfig(this.playerNames.length);
      if (!config) { rolePreview.innerHTML = ''; return; }
      const tags = Object.entries(config)
        .filter(([, c]) => c > 0)
        .map(([role, count]) => {
          const r = Game.roles[role];
          return this.html('span', { className: 'player-tag' },
            this.html('span', {}, r.emoji),
            this.html('span', {}, `${r.name} x${count}`),
          );
        });
      rolePreview.innerHTML = '';
      rolePreview.className = 'player-list';
      tags.forEach(t => rolePreview.appendChild(t));
    };

    const startBtn = this.html('button', {
      className: 'btn btn-gold btn-block',
      onClick: () => this.startGame(),
    }, '🎮 开始游戏');

    const el = this.html('div', {},
      this.html('div', { className: 'header' },
        this.html('h1', {}, '🐺 狼人杀 · 上帝'),
        this.html('div', { className: 'sub' }, '线下面杀辅助工具'),
      ),
      this.html('div', { className: 'card' },
        this.html('h2', {}, this.html('span', { className: 'icon' }, '👥'), '玩家人数'),
        numCtrl,
      ),
      this.html('div', { className: 'card' },
        this.html('h2', {}, this.html('span', { className: 'icon' }, '📝'), '玩家名称'),
        nameList,
      ),
      this.html('div', { className: 'card' },
        this.html('h2', {}, this.html('span', { className: 'icon' }, '🎭'), '角色配置'),
        rolePreview,
        this.html('p', { className: 'info-text' }, '点击上方加减按钮调整人数，角色自动匹配经典配置'),
      ),
      this.html('div', { style: { marginTop: '20px' } }, startBtn),
    );

    this.render(el);
  },

  startGame() {
    const config = Game.getRoleConfig(this.playerNames.length);
    if (!config) {
      this.showToast('请选择 6-15 名玩家');
      return;
    }
    // Check name uniqueness
    const names = this.playerNames.map(n => n.trim());
    if (new Set(names).size !== names.length) {
      this.showToast('玩家名称不能重复');
      return;
    }
    this.roleConfig = config;
    Game.init(names);
    Game.assignRoles(config);
    this.revealIndex = 0;
    this.revealStage = 'cover';
    this.renderRoleReveal();
  },

  // ========== 页面：角色揭晓 ==========
  renderRoleReveal() {
    const players = Game.state.players;
    if (this.revealIndex >= players.length) {
      Game.startNight();
      this.nightStepIndex = 0;
      this.renderNight();
      return;
    }

    const player = players[this.revealIndex];
    const role = Game.roles[player.role];
    const progress = `${this.revealIndex + 1} / ${players.length}`;

    const maskEmoji = this.html('div', {
      className: `mask ${this.revealStage === 'revealed' ? 'revealed' : ''}`,
      onClick: () => {
        this.revealStage = 'revealed';
        this.renderRoleReveal();
      },
    }, this.revealStage === 'cover' ? '❓' : role.emoji);

    const roleName = this.html('div', { className: 'role-name' },
      this.revealStage === 'revealed' ? role.name : '点击查看',
    );

    let nextBtn;
    if (this.revealStage === 'revealed') {
      nextBtn = this.html('button', {
        className: 'btn btn-primary btn-block',
        onClick: () => {
          this.revealIndex++;
          this.revealStage = 'cover';
          this.renderRoleReveal();
        },
      }, '✅ 下一个玩家');
    }

    const el = this.html('div', {},
      this.html('div', { className: 'header' },
        this.html('h1', {}, progress),
        this.html('div', { className: 'sub' }, '请将手机递给对应玩家查看身份'),
      ),
      this.html('div', { className: 'card role-reveal' },
        this.html('div', { className: 'player-name' }, player.name),
        maskEmoji,
        roleName,
        this.html('div', { className: 'tap-hint' },
          this.revealStage === 'cover' ? '👆 点击揭晓角色' : '',
        ),
      ),
      nextBtn || '',
    );

    this.render(el);
  },

  // ========== 页面：夜晚阶段 ==========
  renderNight() {
    const steps = Game.getNightSteps();
    if (steps.length === 0 || this.nightStepIndex >= steps.length) {
      // 夜晚结束，结算
      const deaths = Game.resolveNight();
      Game.startDay(deaths);
      this.renderDay();
      return;
    }

    const step = steps[this.nightStepIndex];
    const alivePlayers = Game.getAlivePlayers().filter(p => {
      // Werewolves can't kill other werewolves (but the "god" decides)
      return true;
    });

    this.selectedTarget = null;

    const stepDots = steps.map((_, i) => {
      let cls = 'step-dot';
      if (i < this.nightStepIndex) cls += ' done';
      if (i === this.nightStepIndex) cls += ' active';
      return this.html('span', { className: cls });
    });

    const playerList = alivePlayers.map(p => {
      const isSelected = this.selectedTarget === p.id;
      return this.html('div', {
        className: `player-tag ${isSelected ? 'selected' : ''}`,
        onClick: () => {
          this.selectedTarget = this.selectedTarget === p.id ? null : p.id;
          this.renderNight(); // re-render
        },
      }, this.html('span', {}, `${p.id + 1}`), p.name);
    });

    const skipBtn = this.html('button', {
      className: 'btn btn-outline',
      onClick: () => {
        if (step.id === 'guard' || step.id === 'werewolf' || step.id === 'seer') {
          Game.setNightAction(step.id, null);
        }
        this.nextNightStep();
      },
    }, '跳过');

    const confirmBtn = this.html('button', {
      className: `btn btn-primary ${this.selectedTarget === null ? '' : 'btn-gold'}`,
      disabled: step.id !== 'witch' && this.selectedTarget === null,
      onClick: () => {
        if (step.id === 'guard') {
          // Can't protect same target two nights in a row
          if (this.selectedTarget === Game.state.lastGuardProtect) {
            this.showToast('不能连续守护同一玩家');
            return;
          }
          Game.setNightAction('guard', this.selectedTarget);
        } else if (step.id === 'werewolf') {
          Game.setNightAction('werewolf', this.selectedTarget);
        } else if (step.id === 'seer') {
          Game.setNightAction('seer', this.selectedTarget);
        } else if (step.id === 'witch') {
          // Witch has special UI
          this.renderWitchOptions();
          return;
        }
        this.nextNightStep();
      },
    }, '✅ 确认');

    let descExtra = '';
    if (step.id === 'werewolf') {
      descExtra = '（狼人意见不一致时上帝最终决定）';
    }

    const el = this.html('div', {},
      this.html('div', { className: 'header' },
        this.html('h1', {}, `🌙 第 ${Game.state.round} 夜`),
      ),
      this.html('div', { className: 'steps' }, ...stepDots),
      this.html('div', { className: 'phase-banner' },
        this.html('span', { className: 'phase-icon' }, step.emoji),
        this.html('div', { className: 'phase-title' }, `${step.name}请行动`),
        this.html('div', { className: 'phase-sub' }, step.desc + descExtra),
      ),
      this.html('div', { className: 'card' },
        this.html('h2', {}, '👥 存活玩家'),
        this.html('div', { className: 'player-list' }, ...playerList),
      ),
      this.html('div', { className: 'btn-group', style: { justifyContent: 'center', marginTop: '16px' } },
        (step.id !== 'witch') ? skipBtn : '',
        confirmBtn,
      ),
    );

    this.render(el);
  },

  renderWitchOptions() {
    const s = Game.state;
    const killedId = s.nightActions.werewolfKill;
    const killedPlayer = killedId !== null ? s.players.find(p => p.id === killedId) : null;

    const options = [];

    // 解药选项（仅在狼人刀了人且解药未用时显示）
    const canSave = killedPlayer && !s.witchAntidoteUsed;
    if (canSave) {
      options.push(this.html('div', {
        className: 'witch-option',
        onClick: () => {
          Game.witchSave(killedId);
          // 还需要决定是否用毒药
          this.renderWitchPoisonStep();
        },
      }, this.html('div', { className: 'title' }, '💚 使用解药'),
        this.html('div', { className: 'desc' }, `救活 ${killedPlayer.name}`),
      ));
    }

    options.push(this.html('div', {
      className: `witch-option ${s.witchAntidoteUsed ? 'used' : ''}`,
      onClick: () => {
        if (s.witchAntidoteUsed) { this.showToast('解药已使用'); return; }
        // Skip saving
        Game.witchSkip();
        this.renderWitchPoisonStep();
      },
    }, this.html('div', { className: 'title' },
      s.witchAntidoteUsed ? '💚 解药（已使用）' : '❌ 不使用解药'),
      this.html('div', { className: 'desc' }, '不救被杀玩家'),
    ));

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' }, this.html('h1', {}, '🧙‍♀️ 女巫请行动')),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '🧙‍♀️'),
          this.html('div', { className: 'phase-title' }, '第一步：使用解药？'),
          this.html('div', { className: 'phase-sub' },
            killedPlayer ? `今晚 ${killedPlayer.name} 被杀` : '今晚无人被杀'),
        ),
        this.html('div', { className: 'card' },
          this.html('div', { className: 'witch-options' }, ...options),
        ),
        this.html('button', {
          className: 'btn btn-outline btn-block', style: { marginTop: '12px' },
          onClick: () => {
            Game.witchSkip();
            this.nextNightStep();
          },
        }, '全部跳过'),
      ),
    );
  },

  renderWitchPoisonStep() {
    const s = Game.state;
    const alivePlayers = Game.getAlivePlayers();

    this.selectedTarget = null;

    const playerList = alivePlayers.map(p => {
      const isSelected = this.selectedTarget === p.id;
      return this.html('div', {
        className: `player-tag ${isSelected ? 'selected' : ''}`,
        onClick: () => {
          this.selectedTarget = this.selectedTarget === p.id ? null : p.id;
          this.renderWitchPoisonStep();
        },
      }, this.html('span', {}, `${p.id + 1}`), p.name);
    });

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' }, this.html('h1', {}, '🧙‍♀️ 女巫请行动')),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '☠️'),
          this.html('div', { className: 'phase-title' }, '第二步：使用毒药？'),
          this.html('div', { className: 'phase-sub' },
            s.witchPoisonUsed ? '毒药已使用' : '选择要毒杀的玩家'),
        ),
        this.html('div', { className: 'card' },
          this.html('h2', {}, '👥 存活玩家'),
          this.html('div', { className: 'player-list' }, ...playerList),
        ),
        this.html('div', { className: 'btn-group', style: { justifyContent: 'center', marginTop: '16px' } },
          this.html('button', {
            className: 'btn btn-outline',
            onClick: () => { this.nextNightStep(); },
          }, '不使用毒药'),
          this.html('button', {
            className: `btn ${this.selectedTarget !== null ? 'btn-red' : 'btn-outline'}`,
            disabled: s.witchPoisonUsed || this.selectedTarget === null,
            onClick: () => {
              if (this.selectedTarget !== null && !s.witchPoisonUsed) {
                Game.witchPoison(this.selectedTarget);
              }
              this.nextNightStep();
            },
          }, '☠️ 使用毒药'),
        ),
      ),
    );
  },

  nextNightStep() {
    this.nightStepIndex++;
    this.selectedTarget = null;
    this.renderNight();
  },

  // ========== 页面：白天阶段 ==========
  renderDay() {
    const s = Game.state;
    if (s.phase === 'gameOver') {
      this.renderGameOver();
      return;
    }

    // Check win condition after night
    if (s.dayStep === 0) {
      const win = Game.checkWinCondition();
      if (win) { this.renderGameOver(); return; }
      this._renderSheriffElection();
    } else if (s.dayStep === 1) {
      this._renderDeathAnnounce();
    } else if (s.dayStep === 2) {
      this._renderSpeech();
    } else if (s.dayStep === 3) {
      this._renderVote();
    }
  },

  _renderSheriffElection() {
    const alivePlayers = Game.getAlivePlayers();

    const candidateList = alivePlayers.map(p => {
      const isCandidate = Game.state.sheriffCandidates.includes(p.id);
      return this.html('div', {
        className: `player-tag ${isCandidate ? 'selected' : ''}`,
        onClick: () => {
          if (isCandidate) {
            Game.removeSheriffCandidate(p.id);
          } else {
            Game.addSheriffCandidate(p.id);
          }
          this._renderSheriffElection();
        },
      }, this.html('span', {}, `${p.id + 1}`), p.name);
    });

    const candidateNames = Game.state.sheriffCandidates
      .map(id => Game.state.players.find(p => p.id === id))
      .filter(Boolean);

    const canProceed = Game.state.sheriffCandidates.length > 0;

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, `☀️ 第 ${Game.state.round} 天`),
        ),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '⭐'),
          this.html('div', { className: 'phase-title' }, '警长竞选'),
          this.html('div', { className: 'phase-sub' }, '选择参选警长的玩家'),
        ),
        this.html('div', { className: 'card' },
          this.html('h2', {}, '👥 参选玩家'),
          this.html('div', { className: 'player-list' }, ...candidateList),
          candidateNames.length > 0
            ? this.html('p', { className: 'info-text' },
                `已选候选: ${candidateNames.map(p => p.name).join('、')}`)
            : '',
        ),
        this.html('div', { className: 'btn-group', style: { justifyContent: 'center', marginTop: '16px' } },
          this.html('button', {
            className: 'btn btn-outline',
            onClick: () => this._skipSheriff(),
          }, '跳过警长'),
          this.html('button', {
            className: 'btn btn-gold',
            disabled: !canProceed,
            onClick: () => this._doSheriffVote(),
          }, '开始投票'),
        ),
      ),
    );
  },

  _skipSheriff() {
    Game.state.dayStep = 1;
    this.renderDay();
  },

  _doSheriffVote() {
    const candidates = Game.state.sheriffCandidates;
    const alivePlayers = Game.getAlivePlayers();

    // Simple: each candidate, tally votes
    const candidatePlayers = candidates.map(id => Game.state.players.find(p => p.id === id)).filter(Boolean);

    const voteMap = {};
    candidates.forEach(id => { voteMap[id] = 0; });

    const setVote = (candId) => {
      // God manually tallies
      voteMap[candId]++;
      this._renderSheriffVoteUI(candidates, alivePlayers, voteMap);
    };

    this._renderSheriffVoteUI(candidates, alivePlayers, voteMap);
  },

  _renderSheriffVoteUI(candidates, alivePlayers, voteMap) {
    const candidatePlayers = candidates.map(id => Game.state.players.find(p => p.id === id)).filter(Boolean);

    const buttons = candidatePlayers.map(cp => {
      return this.html('button', {
        className: 'btn btn-outline btn-sm',
        onClick: () => {
          voteMap[cp.id]++;
          this._renderSheriffVoteUI(candidates, alivePlayers, voteMap);
        },
      }, `${cp.name}: ${voteMap[cp.id]}票`);
    });

    const totalVotes = Object.values(voteMap).reduce((a, b) => a + b, 0);
    const allVoted = totalVotes >= alivePlayers.length;

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, '⭐ 警长投票'),
        ),
        this.html('div', { className: 'card' },
          this.html('h2', {}, '📊 投票计数 (点击+1)'),
          this.html('div', { className: 'btn-group', style: { flexDirection: 'column', gap: '10px' } }, ...buttons),
          this.html('p', { className: 'info-text' }, `已投票: ${totalVotes} / ${alivePlayers.length}`),
          this.html('button', {
            className: 'btn btn-outline btn-sm',
            onClick: () => {
              // Undo last vote
              const last = candidates.find(id => voteMap[id] > 0);
              if (last) voteMap[last]--;
              this._renderSheriffVoteUI(candidates, alivePlayers, voteMap);
            },
          }, '撤销'),
        ),
        this.html('button', {
          className: 'btn btn-gold btn-block',
          disabled: !allVoted,
          onClick: () => {
            // Find winner
            let winner = candidates[0];
            for (const id of candidates) {
              if (voteMap[id] > voteMap[winner]) winner = id;
            }
            Game.electSheriff(winner);
            Game.state.dayStep = 1;
            this.renderDay();
          },
        }, '✅ 确认结果'),
      ),
    );
  },

  _renderDeathAnnounce() {
    const s = Game.state;
    const deaths = s.lastNightDeaths || [];

    const deadList = deaths.length > 0
      ? deaths.map(p => this.html('div', { className: 'dead-tag' }, p.name))
      : [this.html('p', { className: 'info-text' }, '昨晚是平安夜 🌙')];

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, `☀️ 第 ${s.round} 天`),
        ),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, deaths.length > 0 ? '💀' : '🕊️'),
          this.html('div', { className: 'phase-title' },
            deaths.length > 0 ? '死讯宣布' : '平安夜'),
        ),
        this.html('div', { className: 'card' },
          this.html('div', { className: 'dead-list' }, ...deadList),
        ),
        this.html('div', { className: 'status-bar' },
          this.html('span', { className: 'alive' }, `存活: ${Game.getAlivePlayers().length}`),
          this.html('span', { className: 'dead' }, `死亡: ${Game.getDeadPlayers().length}`),
        ),
        this.html('button', {
          className: 'btn btn-primary btn-block',
          onClick: () => {
            // Check hunter death
            const hunterDeath = deaths.find(p => p.role === 'hunter');
            if (hunterDeath) {
              this._renderHunterShoot(hunterDeath);
            } else {
              Game.state.dayStep = 2;
              this.renderDay();
            }
          },
        }, '继续 → 发言阶段'),
      ),
    );
  },

  _renderHunterShoot(hunter) {
    const alivePlayers = Game.getAlivePlayers().filter(p => p.id !== hunter.id);
    this.selectedTarget = null;

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, '🏹 猎人开枪'),
        ),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '🏹'),
          this.html('div', { className: 'phase-title' }, `${hunter.name}（猎人）死亡，可以开枪`),
          this.html('div', { className: 'phase-sub' }, '选择要带走的玩家（可选跳过）'),
        ),
        this.html('div', { className: 'card' },
          this.html('h2', {}, '👥 可选目标'),
          this.html('div', { className: 'player-list' },
            ...alivePlayers.map(p => this.html('div', {
              className: `player-tag ${this.selectedTarget === p.id ? 'selected' : ''}`,
              onClick: () => {
                this.selectedTarget = this.selectedTarget === p.id ? null : p.id;
                this._renderHunterShoot(hunter);
              },
            }, this.html('span', {}, `${p.id + 1}`), p.name)),
          ),
        ),
        this.html('div', { className: 'btn-group', style: { justifyContent: 'center', marginTop: '16px' } },
          this.html('button', {
            className: 'btn btn-outline',
            onClick: () => { Game.state.dayStep = 2; this.renderDay(); },
          }, '不开枪'),
          this.html('button', {
            className: 'btn btn-red',
            disabled: this.selectedTarget === null,
            onClick: () => {
              if (this.selectedTarget !== null) {
                Game.hunterShoot(this.selectedTarget);
              }
              Game.state.dayStep = 2;
              this.renderDay();
            },
          }, '🔫 开枪带走'),
        ),
      ),
    );
  },

  _renderSpeech() {
    const s = Game.state;
    const alivePlayers = s.speechOrder;
    const si = s.speechIndex;

    if (si >= alivePlayers.length) {
      s.dayStep = 3;
      this.renderDay();
      return;
    }

    const currentSpeaker = alivePlayers[si];

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, '🗣️ 发言阶段'),
        ),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '🎤'),
          this.html('div', { className: 'phase-title' }, `请 ${currentSpeaker.name} 发言`),
          this.html('div', { className: 'phase-sub' },
            `发言顺序: ${si + 1} / ${alivePlayers.length}`),
        ),
        this.html('div', { className: 'card' },
          this.html('div', { className: 'speech-list' },
            ...alivePlayers.map((p, i) => this.html('li', {},
              this.html('span', { className: 'speaker' },
                `${i + 1}. ${p.name}` +
                (p.isSheriff ? ' ⭐' : '') +
                (i < si ? ' ✅' : i === si ? ' 🎤' : ' ⏳'),
              ),
            )),
          ),
        ),
        this.html('div', { className: 'btn-group', style: { justifyContent: 'center', marginTop: '16px' } },
          this.html('button', {
            className: 'btn btn-primary btn-block',
            onClick: () => {
              s.speechIndex++;
              this.renderDay();
            },
          }, '下一位发言 →'),
        ),
      ),
    );
  },

  _renderVote() {
    const s = Game.state;
    const alivePlayers = Game.getAlivePlayers();

    const voteMap = {};
    alivePlayers.forEach(p => { voteMap[p.id] = 0; });

    const updateVoteUI = () => {
      this._renderVoteUI(alivePlayers, voteMap);
    };

    s.voteResults = {};
    this._renderVoteUI(alivePlayers, voteMap);
  },

  _renderVoteUI(alivePlayers, voteMap) {
    const totalVotes = Object.values(voteMap).reduce((a, b) => a + b, 0);
    const allVoted = totalVotes >= alivePlayers.length;

    const buttons = alivePlayers.map(p => {
      return this.html('button', {
        className: 'btn btn-outline btn-sm',
        onClick: () => {
          voteMap[p.id]++;
          this._renderVoteUI(alivePlayers, voteMap);
        },
      }, `${p.name}: ${voteMap[p.id]}票`);
    });

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, '🗳️ 投票放逐'),
        ),
        this.html('div', { className: 'card' },
          this.html('h2', {}, '📊 投票计数 (点击+1)'),
          this.html('div', { className: 'btn-group', style: { flexDirection: 'column', gap: '10px' } }, ...buttons),
          this.html('p', { className: 'info-text' }, `已投票: ${totalVotes} / ${alivePlayers.length}`),
          this.html('button', {
            className: 'btn btn-outline btn-sm',
            onClick: () => {
              const last = Object.keys(voteMap).find(id => voteMap[id] > 0);
              if (last) voteMap[last]--;
              this._renderVoteUI(alivePlayers, voteMap);
            },
          }, '撤销'),
        ),
        this.html('button', {
          className: 'btn btn-red btn-block',
          disabled: !allVoted,
          onClick: () => {
            // Find eliminated
            let maxVotes = 0;
            let eliminated = null;
            let tie = false;
            for (const [id, votes] of Object.entries(voteMap)) {
              if (votes > maxVotes) {
                maxVotes = votes;
                eliminated = parseInt(id);
                tie = false;
              } else if (votes === maxVotes) {
                tie = true;
              }
            }

            if (tie && maxVotes > 0) {
              this.showToast('平票！请进入PK发言');
              return;
            }

            if (eliminated !== null && maxVotes > 0) {
              const ep = Game.state.players.find(p => p.id === eliminated);
              this._renderEliminationResult(ep);
            } else {
              Game.state.dayStep = 0;
              Game.startNight();
              this.nightStepIndex = 0;
              this.renderNight();
            }
          },
        }, `确认放逐 (${totalVotes}/${alivePlayers.length})`),
      ),
    );
  },

  _renderEliminationResult(player) {
    Game.eliminatePlayer(player.id);

    // Check if hunter was eliminated
    const isHunter = player.role === 'hunter';

    this.render(
      this.html('div', {},
        this.html('div', { className: 'header' },
          this.html('h1', {}, '🗳️ 放逐结果'),
        ),
        this.html('div', { className: 'phase-banner' },
          this.html('span', { className: 'phase-icon' }, '💀'),
          this.html('div', { className: 'phase-title' }, `${player.name} 被放逐`),
          this.html('div', { className: 'phase-sub' },
            player.idiotRevealed ? '（白痴亮明身份，仍可发言）' : ''),
        ),
        this.html('button', {
          className: 'btn btn-primary btn-block',
          onClick: () => {
            if (isHunter && !player.idiotRevealed) {
              this._renderHunterShoot(player);
            } else {
              // Check win condition
              const win = Game.checkWinCondition();
              if (win) {
                this.renderGameOver();
              } else {
                Game.state.dayStep = 0;
                Game.startNight();
                this.nightStepIndex = 0;
                this.renderNight();
              }
            }
          },
        }, '继续 →'),
      ),
    );
  },

  // ========== 页面：游戏结束 ==========
  renderGameOver() {
    const s = Game.state;
    const isVillagerWin = s.winner === 'villager';

    const el = this.html('div', { className: 'game-over' },
      this.html('div', { className: 'winner-icon' },
        isVillagerWin ? '🎉' : '🐺',
      ),
      this.html('div', { className: 'winner-text' },
        isVillagerWin ? '好人阵营获胜！' : '狼人阵营获胜！',
      ),
      this.html('p', { className: 'info-text', style: { marginTop: '12px' } },
        `共进行 ${s.round} 轮`,
      ),
      this.html('div', { className: 'card', style: { marginTop: '20px', textAlign: 'left' } },
        this.html('h2', {}, '🎭 全部身份'),
        ...s.players.map(p => {
          const role = Game.roles[p.role];
          return this.html('div', {
            className: 'player-tag',
            style: { display: 'flex', justifyContent: 'space-between', width: '100%', cursor: 'default' },
          },
            this.html('span', {},
              this.html('span', {}, `${p.id + 1}. ${p.name}`),
              !p.alive ? this.html('span', { className: 'dead-tag', style: { marginLeft: '8px' } }, '💀') : '',
              p.isSheriff ? this.html('span', { className: 'sheriff-badge', style: { marginLeft: '8px' } }, '⭐警长') : '',
            ),
            this.html('span', {}, `${role.emoji} ${role.name}`),
          );
        }),
      ),
      this.html('button', {
        className: 'btn btn-gold btn-block',
        style: { marginTop: '20px' },
        onClick: () => {
          this.playerNames = [];
          this.roleConfig = {};
          Game.state = null;
          this.renderSetup();
        },
      }, '🔄 再来一局'),
    );

    this.render(el);
  },

  // ========== 工具函数 ==========
  showToast(msg) {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const toast = this.html('div', { className: 'toast' }, msg);
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2000);
  },
};

// Boot
document.addEventListener('DOMContentLoaded', () => App.init());
