insert into tracker.topic_tracks (slug,title,description) values
  ('graphs','Graphs','Practice graph traversal, shortest paths, and connectivity.'),
  ('dynamic-programming','Dynamic Programming','Define states and transitions for counting, optimization, and sequence problems.'),
  ('trees','Trees','Practice traversals, ancestor queries, and combining results across subtrees.');

insert into tracker.topic_sections (track_slug,position,title,goal) values
  ('graphs',1,'Traversal and components','Use DFS or BFS to explore a component in an adjacency list or grid.'),
  ('graphs',2,'Shortest paths','Choose BFS for unweighted paths and Dijkstra for nonnegative edge weights.'),
  ('graphs',3,'Dependencies and connectivity','Track prerequisites, reverse reachability, and changes to connected components.'),
  ('graphs',4,'Final challenge','Choose an approach independently.'),
  ('dynamic-programming',1,'States and transitions','Use smaller instances to count ways or find the best reachable outcome.'),
  ('dynamic-programming',2,'Grids and knapsack','Choose a state that captures position, capacity, or the items already considered.'),
  ('dynamic-programming',3,'Sequences and richer states','Compare prefixes, track extra state, and account for the last choice.'),
  ('dynamic-programming',4,'Final challenge','Choose an approach independently.'),
  ('trees',1,'Traversal and depth','Practice DFS, level-order traversal, and reasoning about depth.'),
  ('trees',2,'Subtrees, paths, and ancestors','Combine subtree results and identify where paths meet.'),
  ('trees',3,'Tree DP and queries','Summarize choices in child subtrees and use the structure of unique paths.'),
  ('trees',4,'Final challenge','Choose an approach independently.');

insert into tracker.topic_questions
  (track_slug,question_key,section_position,position,title,url,platform,source,difficulty,is_final)
values
  ('graphs','lc-200',1,1,'Number of Islands','https://leetcode.com/problems/number-of-islands/','LeetCode','Master workbook','Medium',false),
  ('graphs','lc-547',1,2,'Number of Provinces','https://leetcode.com/problems/number-of-provinces/','LeetCode','Master workbook','Medium',false),
  ('graphs','usaco-895',1,3,'Icy Perimeter','https://usaco.org/index.php?page=viewproblem2&cpid=895','USACO','USACO Guide','Medium',false),
  ('graphs','cses-1667',2,1,'Message Route','https://cses.fi/problemset/task/1667/','CSES','CSES Problem Set','Easy',false),
  ('graphs','lc-994',2,2,'Rotting Oranges','https://leetcode.com/problems/rotting-oranges/','LeetCode','Master workbook','Medium',false),
  ('graphs','cses-1671',2,3,'Shortest Routes I','https://cses.fi/problemset/task/1671/','CSES','CSES Problem Set','Medium',false),
  ('graphs','lc-743',2,4,'Network Delay Time','https://leetcode.com/problems/network-delay-time/','LeetCode','Master workbook','Medium',false),
  ('graphs','lc-207',3,1,'Course Schedule','https://leetcode.com/problems/course-schedule/','LeetCode','Master workbook','Medium',false),
  ('graphs','lc-417',3,2,'Pacific Atlantic Water Flow','https://leetcode.com/problems/pacific-atlantic-water-flow/','LeetCode','Master workbook','Medium',false),
  ('graphs','cses-1676',3,3,'Road Construction','https://cses.fi/problemset/task/1676/','CSES','CSES Problem Set','Medium',false),
  ('graphs','usaco-646',3,4,'Closing the Farm (Gold)','https://usaco.org/index.php?page=viewproblem2&cpid=646','USACO','USACO Guide','Hard',false),
  ('graphs','final-1',4,1,'Flight Discount','https://cses.fi/problemset/task/1195/','CSES','CSES Problem Set','Hard',true),
  ('dynamic-programming','lc-70',1,1,'Climbing Stairs','https://leetcode.com/problems/climbing-stairs/','LeetCode','Master workbook','Easy',false),
  ('dynamic-programming','lc-198',1,2,'House Robber','https://leetcode.com/problems/house-robber/','LeetCode','Master workbook','Medium',false),
  ('dynamic-programming','cses-1633',1,3,'Dice Combinations','https://cses.fi/problemset/task/1633/','CSES','CSES Problem Set','Easy',false),
  ('dynamic-programming','lc-62',2,1,'Unique Paths','https://leetcode.com/problems/unique-paths/','LeetCode','Master workbook','Medium',false),
  ('dynamic-programming','lc-322',2,2,'Coin Change','https://leetcode.com/problems/coin-change/','LeetCode','Master workbook','Medium',false),
  ('dynamic-programming','cses-1158',2,3,'Book Shop','https://cses.fi/problemset/task/1158/','CSES','CSES Problem Set','Medium',false),
  ('dynamic-programming','lc-416',2,4,'Partition Equal Subset Sum','https://leetcode.com/problems/partition-equal-subset-sum/','LeetCode','Master workbook','Medium',false),
  ('dynamic-programming','lc-1143',3,1,'Longest Common Subsequence','https://leetcode.com/problems/longest-common-subsequence/','LeetCode','Master workbook','Medium',false),
  ('dynamic-programming','cses-1639',3,2,'Edit Distance','https://cses.fi/problemset/task/1639/','CSES','CSES Problem Set','Medium',false),
  ('dynamic-programming','usaco-574',3,3,'Fruit Feast','https://usaco.org/index.php?page=viewproblem2&cpid=574','USACO','USACO Guide','Medium',false),
  ('dynamic-programming','usaco-863',3,4,'Teamwork','https://usaco.org/index.php?page=viewproblem2&cpid=863','USACO','USACO Guide','Hard',false),
  ('dynamic-programming','final-1',4,1,'Removal Game','https://cses.fi/problemset/task/1097/','CSES','CSES Problem Set','Hard',true),
  ('trees','lc-104',1,1,'Maximum Depth of Binary Tree','https://leetcode.com/problems/maximum-depth-of-binary-tree/','LeetCode','Master workbook','Easy',false),
  ('trees','lc-102',1,2,'Binary Tree Level Order Traversal','https://leetcode.com/problems/binary-tree-level-order-traversal/','LeetCode','Master workbook','Medium',false),
  ('trees','lc-199',1,3,'Binary Tree Right Side View','https://leetcode.com/problems/binary-tree-right-side-view/','LeetCode','Master workbook','Medium',false),
  ('trees','cses-1674',2,1,'Subordinates','https://cses.fi/problemset/task/1674/','CSES','CSES Problem Set','Easy',false),
  ('trees','lc-543',2,2,'Diameter of Binary Tree','https://leetcode.com/problems/diameter-of-binary-tree/','LeetCode','Master workbook','Easy',false),
  ('trees','lc-236',2,3,'Lowest Common Ancestor of a Binary Tree','https://leetcode.com/problems/lowest-common-ancestor-of-a-binary-tree/','LeetCode','Master workbook','Medium',false),
  ('trees','cses-1688',2,4,'Company Queries II','https://cses.fi/problemset/task/1688/','CSES','CSES Problem Set','Hard',false),
  ('trees','usaco-968',3,1,'Milk Visits (Silver)','https://usaco.org/index.php?page=viewproblem2&cpid=968','USACO','USACO Guide','Medium',false),
  ('trees','cses-1130',3,2,'Tree Matching','https://cses.fi/problemset/task/1130/','CSES','CSES Problem Set','Medium',false),
  ('trees','usaco-766',3,3,'Barn Painting','https://usaco.org/index.php?page=viewproblem2&cpid=766','USACO','USACO Guide','Hard',false),
  ('trees','lc-124',3,4,'Binary Tree Maximum Path Sum','https://leetcode.com/problems/binary-tree-maximum-path-sum/','LeetCode','Master workbook','Hard',false),
  ('trees','final-1',4,1,'Tree Distances II','https://cses.fi/problemset/task/1133/','CSES','CSES Problem Set','Hard',true);

create function public.list_topic_tracks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare owner uuid := tracker.owner_id(); result jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(summary) order by summary.slug),'[]') into result
    from (
      select t.slug,t.title,count(q.question_key) as total,count(p.question_key) as solved
      from tracker.topic_tracks t
      left join tracker.topic_questions q on q.track_slug=t.slug
      left join public.topic_practice_progress p
        on p.user_id=owner and p.track_slug=q.track_slug and p.question_key=q.question_key and p.status='solved'
      group by t.slug,t.title
    ) summary;
  return result;
end
$$;

revoke all on function public.list_topic_tracks() from public, anon, authenticated;
grant execute on function public.list_topic_tracks() to authenticated;
