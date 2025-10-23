// --- Setup ---
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width = 800;
canvas.height = 600;

// --- Sounds ---
const wallHitSound = new Tone.Synth({ oscillator: { type: 'square' }, envelope: { attack: 0.01, decay: 0.1, sustain: 0, release: 0.1 } }).toDestination();
const paddleHitSound = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.01, decay: 0.1, sustain: 0, release: 0.1 } }).toDestination();
const brickHitSound = new Tone.Synth({ oscillator: { type: 'sawtooth' }, envelope: { attack: 0.01, decay: 0.2, sustain: 0.1, release: 0.1 } }).toDestination();
const loseLifeSound = new Tone.Synth({ oscillator: { type: 'fmsine' }, envelope: { attack: 0.1, decay: 0.5, sustain: 0, release: 0.1 } }).toDestination();

// --- Game State ---
let score = 0;
let lives = 3;
let level = 1;
let gameOver = false;
let gameStarted = false;
let isPaused = false;

// --- Paddle ---
const paddle = {
    width: 120,
    height: 20,
    x: canvas.width / 2 - 60,
    y: canvas.height - 40,
    speed: 8,
    dx: 0,
    draw() {
        ctx.fillStyle = '#00ffff';
        ctx.fillRect(this.x, this.y, this.width, this.height);
        ctx.strokeStyle = '#ffffff';
        ctx.strokeRect(this.x, this.y, this.width, this.height);
    },
    update() {
        this.x += this.dx;
        if (this.x < 0) this.x = 0;
        if (this.x + this.width > canvas.width) this.x = canvas.width - this.width;
    }
};

// --- Ball ---
const ball = {
    size: 15,
    x: canvas.width / 2,
    y: canvas.height / 2,
    speed: 20,
    dx: 4,
    dy: -4,
    sticky: false,
    attached: false,
    draw() {
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fillStyle = '#ffff00';
        ctx.fill();
        ctx.closePath();
    },
    update() {
        if (this.attached) {
            this.x = paddle.x + paddle.width / 2;
            this.y = paddle.y - this.size;
            return;
        }

        this.x += this.dx;
        this.y += this.dy;

        // Wall collisions
        if (this.x + this.size > canvas.width || this.x - this.size < 0) {
            this.dx *= -1;
            wallHitSound.triggerAttackRelease('C4', '8n');
        }
        if (this.y - this.size < 0) {
            this.dy *= -1;
            wallHitSound.triggerAttackRelease('C4', '8n');
        }

        // --- UPDATED Paddle collision with bounce angle ---
        if (this.y + this.size > paddle.y && this.x > paddle.x && this.x < paddle.x + paddle.width) {
            paddleHitSound.triggerAttackRelease('G4', '8n');

            if (this.sticky) {
                this.attached = true;
                this.dx = 0;
                this.dy = 0;
            } else {
                // Calculate hit position relative to paddle center
                let hitPoint = this.x - (paddle.x + paddle.width / 2);
                hitPoint = hitPoint / (paddle.width / 2); // normalize between -1 and 1

                // Maximum bounce angle (60 degrees)
                const maxBounceAngle = Math.PI / 3;
                const bounceAngle = hitPoint * maxBounceAngle;

                // Ball speed magnitude
                const speed = Math.sqrt(this.dx * this.dx + this.dy * this.dy);

                // New direction
                this.dx = speed * Math.sin(bounceAngle);
                this.dy = -speed * Math.cos(bounceAngle);

                // Prevent perfectly vertical bounce
                if (Math.abs(this.dx) < 1) {
                    this.dx = this.dx < 0 ? -1 : 1;
                }
            }
        }

        // Bottom (lose life)
        if (this.y + this.size > canvas.height) {
            lives--;
            loseLifeSound.triggerAttackRelease('C3', '4n');
            if (lives === 0) gameOver = true;
            else resetBallAndPaddle();
        }
    }
};

// --- Bricks ---
let bricks = [];
const brickInfo = {
    width: 75,
    height: 20,
    padding: 10,
    offsetX: 45,
    offsetY: 60,
    colors: ['#ff0000','#ff7f00','#ffff00','#00ff00','#0000ff','#8b00ff']
};

// --- Power-ups ---
let powerUps = [];
const POWERUP_CHANCE = 0.3;
function randomPowerUpType() {
    const types = ['wide', 'slow', 'sticky'];
    return types[Math.floor(Math.random() * types.length)];
}
function activatePowerUp(type) {
    if (type === 'wide') {
        paddle.width *= 1.5;
        setTimeout(() => (paddle.width /= 1.5), 8000);
    } else if (type === 'slow') {
        ball.dx *= 0.7; ball.dy *= 0.7;
        setTimeout(() => { ball.dx /= 0.7; ball.dy /= 0.7; }, 8000);
    } else if (type === 'sticky') {
        ball.sticky = true;
        setTimeout(() => (ball.sticky = false), 10000);
    }
}
function updatePowerUps() {
    powerUps.forEach(p => {
        p.y += 2;
        if (p.y + 10 > paddle.y && p.x > paddle.x && p.x < paddle.x + paddle.width) {
            activatePowerUp(p.type);
            p.active = false;
        }
    });
    powerUps = powerUps.filter(p => p.active);
}
function drawPowerUps() {
    powerUps.forEach(p => {
        ctx.fillStyle = '#ffa500';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
        ctx.fill();
    });
}

// --- Brick creation ---
function createBricks(currentLevel) {
    bricks = [];
    const layout = { rows: 5, cols: 9 };
    for (let r = 0; r < layout.rows; r++) {
        for (let c = 0; c < layout.cols; c++) {
            const x = c * (brickInfo.width + brickInfo.padding) + brickInfo.offsetX;
            const y = r * (brickInfo.height + brickInfo.padding) + brickInfo.offsetY;
            bricks.push({ x, y, width: brickInfo.width, height: brickInfo.height, color: brickInfo.colors[r % brickInfo.colors.length] });
        }
    }
}

// --- Collision ---
function checkBrickCollisions() {
    bricks.forEach((brick, index) => {
        if (
            ball.x + ball.size > brick.x &&
            ball.x - ball.size < brick.x + brick.width &&
            ball.y + ball.size > brick.y &&
            ball.y - ball.size < brick.y + brick.height
        ) {
            bricks.splice(index, 1);
            ball.dy *= -1;
            score += 100;
            brickHitSound.triggerAttackRelease('A5', '8n');
            if (Math.random() < POWERUP_CHANCE) {
                powerUps.push({ x: brick.x + brick.width/2, y: brick.y, type: randomPowerUpType(), active: true });
            }
            if (bricks.length === 0) nextLevel();
        }
    });
}

// --- Levels and Reset ---
function resetBallAndPaddle() {
    ball.x = canvas.width / 2;
    ball.y = canvas.height / 2 + 100;
    ball.dx = ball.speed * (Math.random() > 0.5 ? 1 : -1);
    ball.dy = -ball.speed;
    ball.attached = false;
    paddle.x = canvas.width / 2 - paddle.width / 2;
}
function nextLevel() {
    level++;
    score += 500;
    ball.speed += 1;
    createBricks(level);
    resetBallAndPaddle();
}
function resetGame() {
    score = 0; lives = 3; level = 1;
    ball.speed = 4;
    createBricks(level);
    resetBallAndPaddle();
    gameOver = false;
    gameStarted = true;
    gameLoop();
}

// --- High Scores ---
function getHighScores() {
    return JSON.parse(localStorage.getItem('highScores')) || [];
}
function saveHighScores(scores) {
    localStorage.setItem('highScores', JSON.stringify(scores));
}
function handleGameOver(score) {
    let highScores = getHighScores();
    if (highScores.length < 5 || score > highScores[4].score) {
        let initials = prompt("New High Score! Enter your initials:");
        highScores.push({ initials, score });
        highScores.sort((a,b) => b.score - a.score);
        highScores = highScores.slice(0,5);
        saveHighScores(highScores);
    }
}
function drawLeaderboard() {
    const scores = getHighScores();
    ctx.font = '18px "Press Start 2P"';
    ctx.fillStyle = '#ffff00';
    ctx.textAlign = 'left';
    ctx.fillText("TOP SCORES:", 50, 100);
    scores.forEach((s,i)=> {
        ctx.fillText(`${i+1}. ${s.initials} - ${s.score}`, 50, 130 + i*30);
    });
}

// --- Draw Functions ---
function drawUI() {
    ctx.fillStyle = '#fff';
    ctx.font = '20px "Press Start 2P"';
    ctx.fillText(`Score: ${score}`, 20, 35);
    ctx.fillText(`Lives: ${lives}`, canvas.width - 180, 35);
    ctx.fillText(`Level: ${level}`, canvas.width/2 - 80, 35);
    ctx.font = '12px "Press Start 2P"';
    ctx.fillText("Created by Giancarlo Santoro", canvas.width - 350, canvas.height - 10);
}
function drawBricks() {
    bricks.forEach(b => {
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, b.y, b.width, b.height);
    });
}
function drawStartScreen() {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = '40px "Press Start 2P"';
    ctx.fillText('BREAKOUT', canvas.width/2, canvas.height/2 - 80);
    ctx.font = '20px "Press Start 2P"';
    ctx.fillText('Use Arrow Keys to Move', canvas.width/2, canvas.height/2);
    ctx.fillStyle = '#ffff00';
    ctx.fillText('Click to Start', canvas.width/2, canvas.height/2 + 60);
    drawLeaderboard();
}
function drawGameOverScreen() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ff0000';
    ctx.textAlign = 'center';
    ctx.font = '50px "Press Start 2P"';
    ctx.fillText('GAME OVER', canvas.width / 2, canvas.height / 2 - 50);
    ctx.fillStyle = '#fff';
    ctx.font = '24px "Press Start 2P"';
    ctx.fillText(`Final Score: ${score}`, canvas.width / 2, canvas.height / 2 + 20);
    ctx.fillText('Click to Play Again', canvas.width / 2, canvas.height / 2 + 80);
    handleGameOver(score);
}

// --- Game Loop ---
function gameLoop() {
    if (!gameStarted || gameOver) {
        if (gameOver) drawGameOverScreen();
        return;
    }
    if (isPaused) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle = '#ffff00';
        ctx.textAlign = 'center';
        ctx.font = '40px "Press Start 2P"';
        ctx.fillText('PAUSED', canvas.width/2, canvas.height/2);
        requestAnimationFrame(gameLoop);
        return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paddle.update();
    ball.update();
    checkBrickCollisions();
    updatePowerUps();
    paddle.draw();
    ball.draw();
    drawBricks();
    drawPowerUps();
    drawUI();
    requestAnimationFrame(gameLoop);
}

// --- Events ---
function handleKeyDown(e) {
    if (e.key === 'ArrowRight') paddle.dx = paddle.speed;
    else if (e.key === 'ArrowLeft') paddle.dx = -paddle.speed;
    else if (e.key === 'p' || e.key === 'P') isPaused = !isPaused;
    else if (e.key === ' ' && ball.attached) {
        ball.dy = -Math.abs(ball.speed);
        ball.attached = false;
    }
}
function handleKeyUp(e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') paddle.dx = 0;
}
window.addEventListener('keydown', handleKeyDown);
window.addEventListener('keyup', handleKeyUp);
canvas.addEventListener('click', () => {
    if (Tone.context.state !== 'running') Tone.start();
    if (!gameStarted || gameOver) resetGame();
});

// --- Start ---
createBricks(level);
drawStartScreen();