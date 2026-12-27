import { parseWorkouts } from './workouts.js';
// Built-in workouts, written for this app. Watts are % of your threshold power.
const TEXT = `
# First strokes
level: Beginner
focus: Technique
note: Learn the rhythm: reach tall, hinge at the hips, finish past the thighs.
3:00 Warm up | 40-55% | M2
4x [
  1:00 Arms only | 40-60% | M2
  1:00 Full double pole | 55-70% | M3
  0:30 Rest
]
3:00 Cool down | <55% | M2
# Easy 20
level: Beginner
focus: Endurance
note: A steady ski where you could hold a conversation.
4:00 Warm up | 45-60% | M2
12:00 Steady | 60-75% | 30-40spm | M3
4:00 Cool down | <60% | M2
# Rhythm ladder
level: Beginner
focus: Technique
note: Same effort, changing stroke rate.
4:00 Warm up | 45-60% | M3
2:00 Slow and long | 60-80% | 30spm | M4
2:00 Medium | 60-80% | 36spm | M4
2:00 Quick | 60-80% | 42spm | M3
2:00 Easy | <60%
2:00 Slow and long | 60-80% | 30spm | M4
2:00 Medium | 60-80% | 36spm | M4
2:00 Quick | 60-80% | 42spm | M3
3:00 Cool down | <55%
# Steady 45
level: Intermediate
focus: Endurance
note: The backbone of long-distance skiing.
5:00 Warm up | 50-60% | M3
35:00 Steady | 65-75% | 32-42spm | M3
5:00 Cool down | <55% | M2
# Long haul 75
level: Expert
focus: Endurance
note: Vasaloppet pacing practice with short lifts.
8:00 Warm up | 50-60%
5x [
  10:00 Race pace | 68-78% | M4
  2:00 Lift | 85-95% | M5
]
7:00 Cool down | <55%
# Threshold 4 x 4
level: Intermediate
focus: Threshold
note: Controlled and hard. The last round should look like the first.
6:00 Warm up | 50-65% | M3
4x [
  4:00 Hard | 95-105% | 40-48spm | M6
  2:00 Easy | <60% | M3
]
4:00 Cool down | <55%
# Threshold 3 x 10
level: Expert
focus: Threshold
note: Long blocks just under your limit.
8:00 Warm up | 50-65%
3x [
  10:00 Threshold | 92-100% | 38-46spm | M5
  3:00 Easy | <60%
]
5:00 Cool down | <55%
# Pyramid
level: Intermediate
focus: Intervals
note: Up and down again, 1-2-3-4-3-2-1.
5:00 Warm up | 50-65%
1:00 Hard | 110-125%
1:00 Easy | <60%
2:00 Hard | 105-115%
1:00 Easy | <60%
3:00 Hard | 100-108%
1:00 Easy | <60%
4:00 Hard | 95-103%
1:00 Easy | <60%
3:00 Hard | 100-108%
1:00 Easy | <60%
2:00 Hard | 105-115%
1:00 Easy | <60%
1:00 Hard | 110-125%
4:00 Cool down | <55%
# 30/30s
level: Intermediate
focus: Intervals
note: Two sets of ten. Quick hands, full recovery between sets.
6:00 Warm up | 50-65%
10x [
  0:30 Fast | 115-135% | 46-56spm
  0:30 Easy | <60%
]
3:00 Easy | <55%
10x [
  0:30 Fast | 115-135% | 46-56spm
  0:30 Easy | <60%
]
4:00 Cool down | <55%
# Sprint 15
level: Expert
focus: Sprint
note: Short, all out, long recovery.
5:00 Warm up | 50-70%
6x [
  0:15 Sprint | >170%
  1:15 Easy | <55%
]
2:00 Cool down | <55%
# Heavy pulls
level: Intermediate
focus: Strength
note: High resistance and a slow stroke rate. Drive from the core.
5:00 Warm up | 50-65% | M3
6x [
  1:30 Heavy | 85-100% | 25-32spm | M9
  1:30 Easy | <55% | M3
]
4:00 Cool down | <55% | M2
# 5000 m test
level: All levels
focus: Test
note: Pace it evenly. Your time is saved as a record.
6:00 Warm up | 50-65%
2:00 Rest
5km Test | >80%
4:00 Cool down | <55%
# 20 min threshold test
level: Intermediate
focus: Test
note: Best average you can hold for 20 minutes. 95% of it is your threshold power.
8:00 Warm up | 50-70%
2:00 Rest
20:00 Test | >90%
5:00 Cool down | <55%
`;
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const parsed = parseWorkouts(TEXT);
if (parsed.errors.length) throw new Error(parsed.errors.join('; '));
export const LIBRARY = parsed.workouts.map(w => ({ ...w, id: slug(w.name), builtin: true }));

const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const PLANS = [
  { id: 'start', name: 'Get started', note: '4 weeks, 3 short sessions a week.', level: 'Beginner',
    weeks: rep(4, i => [[0, 'first-strokes'], [2, 'easy-20'], [5, i < 2 ? 'easy-20' : 'rhythm-ladder']]) },
  { id: 'fast5k', name: 'Faster 5000 m', note: '6 weeks, 3 sessions a week, with a test at each end.', level: 'Intermediate',
    weeks: rep(6, i => [[1, i === 0 ? '5000-m-test' : i % 2 ? 'threshold-4-x-4' : 'pyramid'], [3, i % 2 ? '30-30s' : 'steady-45'], [5, i === 5 ? '5000-m-test' : 'steady-45']]) },
  { id: 'vasa', name: 'Long-distance base', note: '8 weeks, 4 sessions a week, for races like Vasaloppet.', level: 'Expert',
    weeks: rep(8, i => [[0, 'heavy-pulls'], [2, i % 2 ? 'threshold-3-x-10' : 'threshold-4-x-4'], [4, 'steady-45'], [6, i % 4 === 3 ? 'steady-45' : 'long-haul-75']]) },
];
