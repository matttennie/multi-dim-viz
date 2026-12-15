# Multi-Dimensional Shape Visualizer

See what shapes look like in four dimensions and beyond. Pick a shape, add
dimensions, and watch it turn through directions you cannot point in.

**Try it at [hypershapes.fun](https://hypershapes.fun).** It runs in any
modern browser. There is nothing to install, no account, and no data
collected.

![A 4D hypercube (tesseract) in Planes mode](docs/screenshots/00-hypercube-4d-planes.png)

## How to use it

The controls are in the panel at the top right.

| Control            | What it does                                                              |
| ------------------ | ------------------------------------------------------------------------- |
| **Lines / Planes** | Draw the shape as edges, or as see-through faces.                         |
| **Shape**          | Pick one of the seven shapes listed below.                                |
| **Dimensions**     | Add or remove dimensions, up to 8.                                        |
| **Sides**          | Set the number of sides on the N-gon Prism, from 3 to 12.                 |
| **Rotate**         | Spin the shape the ordinary way, in 3D.                                   |
| **Shape Change**   | Turn the shape through its hidden dimensions. Needs 4 dimensions or more. |
| **Projection**     | Perspective gives the nested look. Orthographic is flat and parallel.     |
| **Show the math**  | Open a plain-language explanation of the shape on screen.                 |

Drag to turn the shape yourself. Scroll or pinch to zoom.

## Colors

Each edge and face is colored by the dimension it runs along. Dimensions 1 to
3 share cyan, and dimensions 4 to 8 each get their own color, so you can see
which parts of the shape reach into which dimension.

## Shapes

| Shape          | Dimensions | What you see                                             |
| -------------- | ---------- | -------------------------------------------------------- |
| Hypercube      | 1 to 8     | Line, square, cube, tesseract, and on up.                |
| Simplex        | 1 to 8     | Line, triangle, tetrahedron, 5-cell, and on up.          |
| Cross-Polytope | 1 to 8     | Line, diamond, octahedron, 16-cell, and on up.           |
| N-gon Prism    | 2 to 8     | A polygon, stretched into a prism in each new dimension. |
| Torus          | 2 to 8     | A ring, then a donut.                                    |
| Sphere         | 2 to 8     | A circle, then a sphere.                                 |
| Möbius Strip   | 3          | A strip with a half twist, so it has only one side.      |

The hypercube, simplex, cross-polytope and prism are exact in every
dimension. Above 3D, the torus and sphere are the familiar surfaces coiled
into each extra dimension, not true higher-dimensional tori and spheres.

## Show the math

**Show the math** opens a drawer that explains how dimensions work, using the
shape on screen as the example. It has small diagrams and a plain-English
reading of each equation.

![The Math drawer open beside a 4D hypercube in Lines mode](docs/screenshots/14-math-drawer.png)

## Contributing

Bug reports, ideas and pull requests are all welcome on
[GitHub](https://github.com/matttennie/multi-dim-viz). To run or change the
code, see the [technical documentation](docs/technical.md).

## License

MIT, see [LICENSE](LICENSE). The bundled Three.js and KaTeX are also
MIT-licensed, and their notices are in
[`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt).

Made by [Matthew Tennie](https://matthewtennie.com)
([github.com/matttennie](https://github.com/matttennie)).
