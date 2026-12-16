# How a post scores

Each eligible post can score up to 100 raw points. The creator can see the detailed breakdown. Public posts show Like counts. Leaderboards show public results.

| Component | Maximum points |
| --- | ---: |
| Relevance | {{earn.weights.0}} |
| Creativity and originality | {{earn.weights.1}} |
| Community value | {{earn.weights.2}} |
| Legitimate Likes | {{earn.weights.3}} |
| Like rate | {{earn.weights.4}} |
| Meaningful responses | {{earn.weights.5}} |

## Content comes first

The first three components make up the AI assessment. Each candidate needs **{{earn.quality}} out of 70** here. A post with 19 content points and 30 engagement points still misses the threshold, even with a 10X Card. AI-assisted work follows the same rules. The preview simulates assessment.

## Which interactions count?

During the post’s {{earn.hours}}-hour window, additional legitimate Likes have diminishing returns. The Like rate uses the first {{earn.viewers}} distinct eligible signed-in viewers at most, with small samples discounted. One Like from a single reader cannot establish a reliable rate.

Each distinct creator making a meaningful qualifying response adds one point, up to {{earn.weights.5}}. Repeat responses from one person cannot fill the bonus. Self-activity and manipulation are excluded. Public Like counts can differ from eligible counts.

## How ties and corrections work

At the starting setting, Card influence on rank is {{earn.rankingInfluence}}. The highest qualifying raw score sets each creator’s rank. Ties favour the higher AI total, then greater originality, then the earlier eligible submission. Check each week’s published rules for its final tie-break, model, scoring curves and cutoffs.

If a candidate is removed before settlement, both [rank and points](/earn/multipliers/) are recalculated. A new creator can move into the Top {{earn.winners}}. Report [factual or technical errors](/social/moderation/). Subjective scoring appeals are excluded. A systemic correction must apply to the whole affected group.
